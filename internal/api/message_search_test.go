package api

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/ericflo/finalechat/internal/store"
)

func TestMessageSearch(t *testing.T) {
	b, agent := setup(t)
	const path = "/api/v1/messages/search"
	const q = "Starlight%_π"
	search := func(text, cursor string, limit int) ([]any, string) {
		t.Helper()
		page := b.must(200, "POST", path, map[string]any{"q": text, "cursor": cursor, "limit": limit})
		if (str(page, "next_cursor") != "") != (str(page, "searched_through") != "") {
			t.Error("expected a timestamp with every continuation cursor")
		}
		return page["messages"].([]any), str(page, "next_cursor")
	}
	for _, data := range []map[string]any{
		{}, {"q": "  "}, {"q": "bad\x00query"}, {"q": strings.Repeat("日", 201)},
		{"q": q, "limit": -1}, {"q": q, "limit": 101}, {"q": q, "cursor": "bad"},
	} {
		b.must(422, "POST", path, data)
	}
	agent.must(403, "POST", path, map[string]any{"q": q})
	newBrowser(t).must(401, "POST", path, map[string]any{"q": q})
	makeThread := func(title string) string {
		t.Helper()
		id := str(sub(agent.must(201, "POST", "/api/v1/threads", map[string]any{"title": title, "agent": "Codex"}), "thread"), "id")
		t.Cleanup(func() { b.must(200, "DELETE", "/api/v1/threads/"+id, nil) })
		return id
	}
	first, second := makeThread("Project plan"), makeThread("Build history")
	base := "/api/v1/threads/" + first
	post := func(thread, body string) string {
		t.Helper()
		return str(sub(agent.must(201, "POST", "/api/v1/threads/"+thread+"/messages", map[string]any{"body": body}), "message"), "id")
	}
	id := post(first, strings.Repeat("🌱", 480)+q+strings.Repeat("!", 380))
	b.must(200, "PUT", "/api/v1/messages/"+id+"/saved", map[string]any{"saved": true})
	b.must(200, "PATCH", base, map[string]any{"archived": true})
	status, upload := postFiles(t, agent.token, "/api/v1/threads/"+second+"/messages", nil, map[string][]byte{q + ".txt": []byte("example")})
	if status != 201 {
		t.Fatalf("upload: %d %v", status, upload)
	}
	file := str(sub(upload, "message"), "id")
	post(second, "Starlight elsewhere π")
	deleted := post(second, q)
	agent.must(200, "DELETE", "/api/v1/messages/"+deleted, nil)

	ctx := context.Background()
	otherID := uuid.New()
	if _, err := testPool.Exec(ctx, "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')", otherID, "search-other@example.com"); err != nil {
		t.Fatal(err)
	}
	defer testPool.Exec(ctx, "DELETE FROM users WHERE id=$1", otherID)
	foreign, _, err := testAPI.store.CreateThread(ctx, otherID, store.ThreadInput{Title: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, err := testAPI.store.CreateMessage(ctx, otherID, foreign.ID, store.MessageInput{Body: q, Sender: store.SenderAgent, Origin: store.OriginToken, Format: "text", Importance: "normal"}); err != nil {
		t.Fatal(err)
	}

	before := sub(b.must(200, "GET", base, nil), "thread")
	hits, next := search(" STARLIGHT%_π ", "", 1)
	if len(hits) != 1 || next == "" || hits[0].(map[string]any)["id"] != file {
		t.Fatalf("expected filename match and continuation: %v, %s", hits, next)
	}
	hits, next = search(q, next, 1)
	if len(hits) != 1 || next != "" {
		t.Fatalf("expected one older match: %v, %s", hits, next)
	}
	item := hits[0].(map[string]any)
	if item["id"] != id || item["thread_id"] != first || item["saved"] != true || item["title"] != "Project plan" ||
		!strings.Contains(str(item, "preview"), q) || len([]rune(str(item, "preview"))) > 320 {
		t.Fatalf("unexpected match: %v", item)
	}
	after := sub(b.must(200, "GET", base, nil), "thread")
	for _, key := range []string{"last_activity_at", "last_read_at", "unread_count", "archived_at"} {
		if before[key] != after[key] {
			t.Errorf("search changed %s", key)
		}
	}

	// Cover the scan boundary independently of hit count. Equal timestamps
	// exercise the id tie-breaker when continuing with the supplied cursor.
	if _, err := testPool.Exec(ctx, `INSERT INTO messages (id, user_id, thread_id, sender, body, created_at)
		SELECT gen_random_uuid(), t.user_id, t.id, 'agent', 'recent search fixture', now() + interval '1 day'
		FROM threads t CROSS JOIN generate_series(1,1000) WHERE t.id=$1`, second); err != nil {
		t.Fatal(err)
	}
	hits, next = search(q, "", 10)
	if len(hits) != 0 || next == "" {
		t.Fatal("missing continuation across a batch with no matches")
	}
	hits, _ = search(q, next, 10)
	if len(hits) != 2 {
		t.Fatalf("lost older results: %v", hits)
	}
	seen := make(map[any]bool)
	next = ""
	for {
		hits, next = search("recent search fixture", next, 100)
		for _, hit := range hits {
			key := hit.(map[string]any)["id"]
			if seen[key] {
				t.Fatal("repeated hit across a page boundary")
			}
			seen[key] = true
		}
		if next == "" {
			break
		}
	}
	if len(seen) != 1000 {
		t.Errorf("found %d messages, want 1000", len(seen))
	}
}

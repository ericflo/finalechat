package api

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/ericflo/finalechat/internal/store"
)

func assertSearchAttachment(t *testing.T, item map[string]any, filename string) {
	t.Helper()
	files, ok := item["attachments"].([]any)
	if !ok || len(files) != 1 {
		t.Fatalf("expected one attachment for %v", item)
	}
	file := files[0].(map[string]any)
	if file["filename"] != filename || file["message_id"] != item["id"] || file["thread_id"] != item["thread_id"] ||
		file["url"] != "/api/v1/attachments/"+str(file, "id") || file["object_key"] != nil {
		t.Fatalf("unexpected attachment %v", file)
	}
}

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
		{"q": q, "from": "unknown"},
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
	b.must(400, "POST", path, map[string]any{"q": q, "thread_id": "bad-id"})
	agent.must(403, "POST", path, map[string]any{"q": q, "thread_id": first})
	for _, thread := range []string{foreign.ID.String(), uuid.NewString()} {
		page := b.must(200, "POST", path, map[string]any{"q": q, "thread_id": thread})
		if str(page, "thread_id") != thread || len(page["messages"].([]any)) != 0 || page["next_cursor"] != nil {
			t.Errorf("unexpected results for inaccessible thread: %v", page)
		}
	}
	hits, next := search(" STARLIGHT%_π ", "", 1)
	if len(hits) != 1 || next == "" || hits[0].(map[string]any)["id"] != file {
		t.Fatalf("expected filename match and continuation: %v, %s", hits, next)
	}
	if hits[0].(map[string]any)["attachments"] != nil {
		t.Fatal("ordinary message search should only contain filenames")
	}
	filesThread := "/api/v1/threads/" + second
	fileBefore := sub(b.must(200, "GET", filesThread, nil), "thread")
	b.must(200, "POST", path, map[string]any{"q": q, "with_files": true})
	fileAfter := sub(b.must(200, "GET", filesThread, nil), "thread")
	if fileBefore["unread_count"] != fileAfter["unread_count"] || fileBefore["last_read_at"] != fileAfter["last_read_at"] {
		t.Error("file search changed the read marker")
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

	const text = "Fixture for sender filters"
	messages := "/api/v1/threads/" + second + "/messages"
	mine := str(sub(b.must(201, "POST", messages, map[string]any{"body": text}), "message"), "id")
	mirror := str(sub(agent.must(201, "POST", messages, map[string]any{"body": text, "sender": "user"}), "message"), "id")
	agent.must(201, "POST", messages, map[string]any{"body": text, "sender": "system"})
	status, upload = postFiles(t, agent.token, messages, map[string]string{"body": text}, map[string][]byte{"plan.txt": []byte("example")})
	if status != 201 {
		t.Fatalf("upload: %d %v", status, upload)
	}
	plan := str(sub(upload, "message"), "id")
	// The word used to show up as "…e color pairs passed except tidepool",
	// even on desktop. Both lists should keep the complete short message.
	sentence := "All the color pairs passed except tidepool on light gray."
	short := post(second, sentence)
	b.must(200, "PUT", "/api/v1/messages/"+short+"/saved", map[string]any{"saved": true})
	for _, page := range []map[string]any{
		b.must(200, "POST", path, map[string]any{"q": "tidepool"}),
		b.must(200, "GET", "/api/v1/saved-messages?q=tidepool", nil),
	} {
		if rows := page["messages"].([]any); len(rows) != 1 || str(rows[0].(map[string]any), "preview") != sentence {
			t.Fatalf("lost the start of a short message: %v", rows)
		}
	}
	longQuery := strings.Repeat("日", 200)
	post(second, strings.Repeat("🌱", 300)+longQuery+strings.Repeat("!", 300))
	longHits, _ := search(longQuery, "", 1)
	if len(longHits) != 1 {
		t.Fatalf("missing long query: %v", longHits)
	}
	if preview := str(longHits[0].(map[string]any), "preview"); len([]rune(preview)) != 320 || !strings.Contains(preview, longQuery) {
		t.Fatalf("truncated the match in a long message: %q", preview)
	}
	for _, tc := range []struct {
		query, from string
		files       bool
		want        string
	}{
		{text, "me", false, mine},
		{text, "terminal", false, mirror},
		{text, "agent", false, plan},
		{text, "", true, plan},
		{text, "terminal", true, ""},
		{q, "agent", true, file},
		{q, "me", true, ""},
	} {
		page := b.must(200, "POST", path, map[string]any{"q": tc.query, "from": tc.from, "with_files": tc.files})
		got := page["messages"].([]any)
		if tc.want == "" && len(got) == 0 {
			continue
		}
		if len(got) != 1 || got[0].(map[string]any)["id"] != tc.want {
			t.Errorf("search %+v returned %v", tc, got)
		} else if tc.files {
			name := "plan.txt"
			if tc.want == file {
				name = q + ".txt"
			}
			assertSearchAttachment(t, got[0].(map[string]any), name)
		}
	}

	// Cover the scan boundary independently of hit count. Equal timestamps
	// exercise the id tie-breaker when continuing with the supplied cursor.
	if _, err := testPool.Exec(ctx, `INSERT INTO messages (id, user_id, thread_id, sender, body, created_at)
		SELECT gen_random_uuid(), t.user_id, t.id, 'agent', 'recent search fixture', now() + interval '1 day'
		FROM threads t CROSS JOIN generate_series(1,1000) WHERE t.id=$1`, second); err != nil {
		t.Fatal(err)
	}
	// None of the thousand newer messages belong to the first (archived)
	// thread. Its match must be in the very first page.
	scoped := b.must(200, "POST", path, map[string]any{"q": q, "thread_id": first})
	if got := scoped["messages"].([]any); str(scoped, "thread_id") != first || len(got) != 1 ||
		got[0].(map[string]any)["id"] != id || scoped["next_cursor"] != nil {
		t.Fatalf("another thread consumed the search batch: %v", scoped)
	}
	// Inside the second thread, keep the same scope across empty pages
	// and find the older file by name, excluding deleted messages.
	params := map[string]any{"q": q, "thread_id": second, "from": "agent", "with_files": true}
	scoped = b.must(200, "POST", path, params)
	if len(scoped["messages"].([]any)) != 0 || str(scoped, "thread_id") != second ||
		str(scoped, "next_cursor") == "" || str(scoped, "searched_through") == "" {
		t.Fatalf("missing thread continuation: %v", scoped)
	}
	params["cursor"] = scoped["next_cursor"]
	scoped = b.must(200, "POST", path, params)
	got := scoped["messages"].([]any)
	if str(scoped, "thread_id") != second || len(got) != 1 || got[0].(map[string]any)["id"] != file || scoped["next_cursor"] != nil {
		t.Fatalf("lost thread filter on continuation: %v", scoped)
	}
	assertSearchAttachment(t, got[0].(map[string]any), q+".txt")
	hits, next = search(q, "", 10)
	if len(hits) != 0 || next == "" {
		t.Fatal("missing continuation across a batch with no matches")
	}
	hits, _ = search(q, next, 10)
	if len(hits) != 2 {
		t.Fatalf("lost older results: %v", hits)
	}
	filtered := b.must(200, "POST", path, map[string]any{"q": text, "from": "me"})
	if len(filtered["messages"].([]any)) != 0 || str(filtered, "next_cursor") == "" {
		t.Fatal("expected a continuation after a batch from other senders")
	}
	filtered = b.must(200, "POST", path, map[string]any{"q": text, "from": "me", "cursor": str(filtered, "next_cursor")})
	if got := filtered["messages"].([]any); len(got) != 1 || got[0].(map[string]any)["id"] != mine {
		t.Fatalf("lost older filtered match: %v", got)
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

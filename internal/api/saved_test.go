package api

import (
	"context"
	"net/url"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/ericflo/finalechat/internal/store"
)

func TestSavedMessages(t *testing.T) {
	b, a := setup(t)
	const list = "/api/v1/saved-messages"
	const path = "/api/v1/messages/"
	thread := str(sub(a.must(201, "POST", "/api/v1/threads", map[string]any{"title": "Field notes", "agent": "Bot"}), "thread"), "id")
	base := "/api/v1/threads/" + thread
	t.Cleanup(func() { b.must(200, "DELETE", base, nil) })
	first := str(sub(a.must(201, "POST", base+"/messages", map[string]any{"body": strings.Repeat("🪴", 350) + "95%_done"}), "message"), "id")
	status, res := postFiles(t, a.token, base+"/messages", nil, map[string][]byte{"garden.txt": []byte("file contents")})
	if status != 201 {
		t.Fatalf("post file: %d %v", status, res)
	}
	second := str(sub(res, "message"), "id")
	before := sub(b.must(200, "GET", base, nil), "thread")
	save := func(id string, value bool) {
		t.Helper()
		result := b.must(200, "PUT", path+id+"/saved", map[string]any{"saved": value})
		if result["saved"] != value || result["thread_id"] != thread || result["message_id"] != id {
			t.Fatalf("unexpected update: %v", result)
		}
	}
	check := func(q string, ids ...string) string {
		t.Helper()
		page := b.must(200, "GET", list+"?"+q, nil)
		items := page["messages"].([]any)
		if len(items) != len(ids) {
			t.Fatalf("unexpected saved count for %q: %v", q, items)
		}
		for i, id := range ids {
			item := items[i].(map[string]any)
			if q == "q=%25_" && !strings.Contains(str(item, "preview"), "%_done") {
				t.Fatalf("missing match in long preview: %v", item)
			}
			if item["id"] != id || item["thread_id"] != thread || item["title"] != "Field notes" || len([]rune(str(item, "preview"))) > 320 {
				t.Fatalf("unexpected preview: %v", item)
			}
		}
		return str(page, "next_cursor")
	}
	b.must(422, "PUT", path+first+"/saved", map[string]any{})
	b.must(422, "GET", list+"?cursor=bad", nil)
	b.must(422, "GET", list+"?limit=0", nil)
	save(first, true)
	save(second, true)
	save(first, true)
	after := sub(b.must(200, "GET", base, nil), "thread")
	for _, key := range []string{"last_activity_at", "last_read_at", "unread_count", "preview"} {
		if before[key] != after[key] {
			t.Errorf("saving changed %s", key)
		}
	}
	a.must(403, "GET", list, nil)
	a.must(403, "PUT", path+first+"/saved", map[string]any{"saved": false})
	for _, client := range []*client{a, b} {
		one := sub(client.must(200, "GET", path+first, nil), "message")
		many := client.must(200, "GET", base+"/messages", nil)["messages"].([]any)
		for _, item := range []map[string]any{one, many[0].(map[string]any)} {
			if client == b && item["saved"] != true || client == a && item["saved"] != nil {
				t.Fatal("bookmark visibility differs from authentication")
			}
		}
	}
	b.must(200, "PATCH", base, map[string]any{"archived": true})
	check("q=FIELD+notes", second, first)
	check("thread_id="+thread+"&q=Garden", second)
	check("q=%25_", first)
	check("thread_id=" + uuid.NewString())
	cursor := check("limit=1", second)
	if cursor == "" {
		t.Fatal("missing saved page cursor")
	}
	save(second, false)
	check("cursor="+url.QueryEscape(cursor), first)
	a.must(200, "DELETE", path+first, nil)
	check("")
	b.must(404, "PUT", path+first+"/saved", map[string]any{"saved": true})

	ctx := context.Background()
	otherID := uuid.New()
	if _, err := testPool.Exec(ctx, "INSERT INTO users (id, email, password_hash) VALUES ($1, $2, 'x')", otherID, "saved-other@example.com"); err != nil {
		t.Fatal(err)
	}
	defer testPool.Exec(ctx, "DELETE FROM users WHERE id = $1", otherID)
	foreign, _, err := testAPI.store.CreateThread(ctx, otherID, store.ThreadInput{Title: "Other"})
	if err != nil {
		t.Fatal(err)
	}
	msg, _, _, err := testAPI.store.CreateMessage(ctx, otherID, foreign.ID, store.MessageInput{Body: "Private", Sender: store.SenderAgent, Origin: store.OriginToken, Format: "text", Importance: "normal"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := testAPI.store.SetMessageSaved(ctx, otherID, msg.ID, true); err != nil {
		t.Fatal(err)
	}
	b.must(404, "PUT", path+msg.ID.String()+"/saved", map[string]any{"saved": false})
	check("")
}

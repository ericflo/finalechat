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
			if strings.Contains(q, "with_files=1") || strings.Contains(q, "with_files=true") {
				assertSearchAttachment(t, item, "garden.txt")
			} else if item["attachments"] != nil {
				t.Fatal("ordinary saved results should only contain filenames")
			}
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
	b.must(422, "GET", list+"?q=bad%00text", nil)
	b.must(422, "GET", list+"?from=unknown", nil)
	b.must(422, "GET", list+"?with_files=unknown", nil)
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
	check("thread_id="+thread+"&from=agent&with_files=1&q=Garden", second)
	check("from=me&with_files=true")
	check("with_files=true", second)
	check("from=agent&with_files=false", second, first)
	check("q=%25_", first)
	check("thread_id=" + uuid.NewString())
	cursor := check("limit=1", second)
	if cursor == "" {
		t.Fatal("missing saved page cursor")
	}
	check("cursor="+url.QueryEscape(cursor)+"&from=agent", first)
	check("cursor=" + url.QueryEscape(cursor) + "&with_files=1")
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

func TestReplyAttribution(t *testing.T) {
	b, a := setup(t)
	thread := str(sub(a.must(201, "POST", "/api/v1/threads", map[string]any{"title": "Reply sources"}), "thread"), "id")
	base := "/api/v1/threads/" + thread
	t.Cleanup(func() { b.must(200, "DELETE", base, nil) })
	preview := func(result map[string]any, origin string) {
		t.Helper()
		if th := sub(result, "thread"); str(th, "preview_origin") != origin {
			t.Fatalf("expected preview origin %q, got %v", origin, th)
		}
	}
	body := "Attribution check " + thread
	mirror := a.must(201, "POST", base+"/messages", map[string]any{"body": body, "sender": "user"})
	preview(mirror, "token")
	reply := b.must(201, "POST", base+"/messages", map[string]any{"body": body})
	preview(reply, "session")
	ids := map[string]string{
		str(sub(mirror, "message"), "id"): "token",
		str(sub(reply, "message"), "id"):  "session",
	}
	for id := range ids {
		b.must(200, "PUT", "/api/v1/messages/"+id+"/saved", map[string]any{"saved": true})
	}
	for from, origin := range map[string]string{"me": "session", "terminal": "token"} {
		page := b.must(200, "GET", "/api/v1/saved-messages?thread_id="+thread+"&from="+from, nil)
		if rows := page["messages"].([]any); len(rows) != 1 || str(rows[0].(map[string]any), "origin") != origin {
			t.Fatalf("incorrect saved messages from %s: %v", from, rows)
		}
	}
	for _, page := range []map[string]any{
		b.must(200, "GET", "/api/v1/saved-messages?thread_id="+thread, nil),
		b.must(200, "POST", "/api/v1/messages/search", map[string]any{"q": body}),
	} {
		rows := page["messages"].([]any)
		if len(rows) != 2 {
			t.Fatalf("expected both replies, got %v", rows)
		}
		for _, row := range rows {
			m := row.(map[string]any)
			if str(m, "sender") != "user" || str(m, "origin") != ids[str(m, "id")] {
				t.Fatalf("incorrect excerpt attribution: %v", m)
			}
		}
	}
	preview(b.must(200, "DELETE", "/api/v1/messages/"+str(sub(reply, "message"), "id"), nil), "token")
	preview(b.must(200, "GET", base, nil), "token")
	question := a.must(201, "POST", base+"/questions", map[string]any{"prompt": "When?", "allow_freeform": true})
	preview(question, "")
	id := str(sub(question, "question"), "id")
	preview(b.must(200, "POST", "/api/v1/questions/"+id+"/answer", map[string]any{"text": "Now"}), "session")
}

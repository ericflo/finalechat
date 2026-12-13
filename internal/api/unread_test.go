package api

import (
	"testing"
	"time"

	"github.com/google/uuid"
)

func TestMarkThreadUnread(t *testing.T) {
	b, a := setup(t)
	create := func() string {
		t.Helper()
		path := "/api/v1/threads/" + str(sub(b.must(201, "POST", "/api/v1/threads", map[string]any{"title": "Read later"}), "thread"), "id")
		t.Cleanup(func() { b.must(200, "DELETE", path, nil) })
		return path
	}
	base := create()
	unread := base + "/unread"
	latest := map[string]any{}
	a.must(403, "POST", unread, latest)
	newBrowser(t).must(401, "POST", unread, latest)
	b.must(404, "POST", "/api/v1/threads/"+uuid.NewString()+"/unread", latest)
	b.must(422, "POST", unread, latest)
	b.must(404, "POST", unread, map[string]any{"message_id": "bad"})

	post := func(path, sender string) map[string]any {
		t.Helper()
		return sub(a.must(201, "POST", path+"/messages", map[string]any{"sender": sender, "body": "Status update"}), "message")
	}
	first := post(base, "agent")
	second := post(base, "system")
	mirror := post(base, "user")
	deleted := post(base, "agent")
	a.must(200, "DELETE", "/api/v1/messages/"+str(deleted, "id"), nil)
	b.must(200, "POST", base+"/read", latest)
	before := sub(b.must(200, "PATCH", base, map[string]any{"archived": true, "muted": true}), "thread")
	for _, msg := range []map[string]any{deleted, mirror, post(create(), "agent")} {
		b.must(404, "POST", unread, map[string]any{"message_id": msg["id"]})
	}
	if th := sub(b.must(200, "GET", base, nil), "thread"); th["unread_count"] != float64(0) {
		t.Fatal("invalid requests changed the read marker")
	}

	check := func(input map[string]any, target map[string]any, count int) {
		t.Helper()
		thread := sub(b.must(200, "POST", unread, input), "thread")
		for _, field := range []string{"last_activity_at", "archived_at", "muted", "updated_at", "preview"} {
			if thread[field] != before[field] {
				t.Errorf("marking unread changed %s", field)
			}
		}
		at, err := time.Parse(time.RFC3339Nano, str(target, "created_at"))
		if err != nil {
			t.Fatal(err)
		}
		marker, err := time.Parse(time.RFC3339Nano, str(thread, "last_read_at"))
		if err != nil || at.Sub(marker) != time.Microsecond || thread["unread_count"] != float64(count) {
			t.Fatalf("expected %d unread starting at %v, got %v", count, at, thread)
		}
	}
	check(latest, second, 1)
	check(map[string]any{"message_id": first["id"]}, first, 2)
	check(latest, first, 2)
	if th := sub(b.must(200, "POST", base+"/read", latest), "thread"); th["unread_count"] != float64(0) {
		t.Fatal("marking read no longer clears unread messages")
	}
}

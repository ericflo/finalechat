package api

import (
	"net/http"
	"testing"
)

func TestSharedAttachments(t *testing.T) {
	b, a := setup(t)
	ref := "/api/v1/threads/ext:shared-files"
	post := func(files map[string][]byte) map[string]any {
		t.Helper()
		status, out := postFiles(t, a.token, ref+"/messages", nil, files)
		if status != http.StatusCreated {
			t.Fatalf("posting files: %d %v", status, out)
		}
		return sub(out, "message")
	}
	png := makePNG(t, 12, 8)
	first := post(map[string][]byte{"Layout_100%.png": png, "layoutX1000.png": png})
	second := post(map[string][]byte{"notes.txt": []byte("draft")})
	path := ref + "/attachments"
	if status, _ := postFiles(t, a.token, path, nil, map[string][]byte{"private-pending.txt": []byte("unsent")}); status != http.StatusCreated {
		t.Fatalf("pending upload: %d", status)
	}

	get := func(query string) map[string]any {
		t.Helper()
		return b.must(200, "GET", path+query, nil)
	}
	list := func(out map[string]any) []any {
		t.Helper()
		return out["attachments"].([]any)
	}
	page := get("?limit=1")
	if got := list(page); len(got) != 1 || str(got[0].(map[string]any), "message_id") != str(second, "id") {
		t.Fatalf("newest shared file first: %v", page)
	}
	// Deleting the anchor must not skip the older page.
	a.must(200, "DELETE", "/api/v1/messages/"+str(second, "id"), nil)
	next := get("?cursor=" + str(page, "next_cursor"))
	if len(list(next)) != 2 || next["next_cursor"] != nil {
		t.Fatalf("second page: %v", next)
	}
	if got := list(get("?kind=file")); len(got) != 0 {
		t.Fatalf("deleted or unattached files leaked: %v", got)
	}
	found := list(get("?kind=image&q=layout_100%25"))
	if len(found) != 1 {
		t.Fatalf("literal substring: %v", found)
	}
	image := found[0].(map[string]any)
	if str(image, "message_id") != str(first, "id") || str(image, "thumb_url") == "" || str(image, "url") == "" {
		t.Fatalf("image metadata: %v", image)
	}
	// Both images belong to one message. Pagination must return each once.
	p1 := get("?limit=1&kind=image&q=Layout")
	p2 := get("?limit=1&kind=image&q=Layout&cursor=" + str(p1, "next_cursor"))
	if len(list(p1)) != 1 || len(list(p2)) != 1 || p2["next_cursor"] != nil || str(list(p1)[0].(map[string]any), "id") == str(list(p2)[0].(map[string]any), "id") {
		t.Fatalf("repeated or missing result: %v %v", p1, p2)
	}
	idPath := "/api/v1/threads/" + str(first, "thread_id") + "/attachments"
	if len(list(a.must(200, "GET", idPath, nil))) != 2 {
		t.Fatal("agent could not list shared attachments")
	}
	for _, invalid := range []string{"?limit=0", "?limit=101", "?kind=unknown", "?cursor=bad"} {
		b.must(422, "GET", path+invalid, nil)
	}
	other := newBrowser(t)
	other.must(401, "GET", idPath, nil)
	signup, limiter := testAPI.cfg.Signup, testAPI.registerLimiter
	testAPI.cfg.Signup, testAPI.registerLimiter = "open", newRateLimiter(1000)
	defer func() { testAPI.cfg.Signup, testAPI.registerLimiter = signup, limiter }()
	other.must(201, "POST", "/api/v1/auth/register", map[string]any{"email": "files-test@example.com", "password": "fixture-password"})
	other.must(404, "GET", idPath, nil)
	other.must(404, "GET", path, nil)
}

package api

import (
	"errors"
	"sync"
	"testing"

	"github.com/ericflo/finalechat/internal/store"
)

func TestRelayRetry(t *testing.T) {
	b, a := setup(t)
	ref := "/api/v1/threads/ext:retry-delivery"
	thread := sub(a.must(201, "POST", "/api/v1/threads", map[string]any{"external_id": "retry-delivery", "agent": "eagent"}), "thread")
	t.Cleanup(func() { b.must(200, "DELETE", ref, nil) })
	upload := func(name, text string) string {
		t.Helper()
		status, out := postFiles(t, a.token, ref+"/attachments", nil, map[string][]byte{name: []byte(text)})
		if status != 201 {
			t.Fatalf("upload %d %v", status, out)
		}
		return str(out["attachments"].([]any)[0].(map[string]any), "id")
	}
	files := []string{upload("a.txt", "one"), upload("b.txt", "two")}
	source := "01a07a60-a438-78f0-9a26-138cf1ecfa9d"
	body := "Please compare\n\nthe files."
	post := sub(b.must(201, "POST", ref+"/messages", map[string]any{
		"body": body, "format": "text", "attachments": files,
		"meta": map[string]any{"eagent.client": map[string]any{"v": 1}, "finalechat.reply_to": source, "other": true},
	}), "message")
	id := str(post, "id")
	path := "/api/v1/messages/" + id + "/retry"
	req := map[string]string{"target": "worker"}
	setReceipt := func(state string) {
		t.Helper()
		a.must(200, "PATCH", ref, map[string]any{"meta": map[string]any{
			"relay":          map[string]string{"agent": "codex", "target": "worker"},
			"relay_receipts": map[string]string{id: state},
		}})
	}
	a.must(403, "POST", path, req)
	newBrowser(t).must(401, "POST", path, req)
	b.must(409, "POST", path, req)
	mirror := sub(a.must(201, "POST", ref+"/messages", map[string]any{"body": "terminal", "sender": "user"}), "message")
	b.must(422, "POST", "/api/v1/messages/"+str(mirror, "id")+"/retry", req)
	setReceipt("failed")
	b.must(409, "POST", path, map[string]string{"target": "someone-else"})
	// Simulate a new receipt arriving between the preflight and binding
	// the copied attachments. The transactional check must still reject it.
	guard := &store.RelayRetry{Original: uuidMust(t, id), Target: "worker"}
	user := principalUser(t, a)
	threadID := uuidMust(t, str(thread, "id"))
	ctx := t.Context()
	current, err := testAPI.store.GetThread(ctx, user, threadID)
	if err != nil || !guard.Allowed(current) {
		t.Fatalf("retry should be allowed: %v", err)
	}
	setReceipt("delivered")
	_, _, _, err = testAPI.store.CreateMessage(ctx, user, threadID, store.MessageInput{
		Sender: store.SenderUser, Origin: store.OriginSession, Format: "text", Body: body, Importance: store.ImportanceNormal, RelayRetry: guard,
	})
	if !errors.Is(err, store.ErrInvalidState) {
		t.Fatalf("late receipt: %v", err)
	}
	setReceipt("failed")
	// Two tabs can race while files are being copied. Only one new post
	// and one new set of attachment rows should survive.
	var wg sync.WaitGroup
	var statuses [2]int
	var results [2]map[string]any
	for i := range 2 {
		wg.Go(func() { statuses[i], results[i] = b.do("POST", path, req) })
	}
	wg.Wait()
	if statuses != [2]int{201, 200} && statuses != [2]int{200, 201} {
		t.Fatalf("retry statuses %v %v", statuses, results)
	}
	retried := sub(results[0], "message")
	if sub(results[1], "message")["id"] != retried["id"] || retried["id"] == id || retried["body"] != body || retried["format"] != "text" || retried["origin"] != "session" {
		t.Fatalf("retry mismatch: %v", results)
	}
	meta := sub(retried, "meta")
	if meta["eagent.route"] != "agent" || meta["finalechat.retry_of"] != id || meta["eagent.client"] == nil || meta["finalechat.reply_to"] != source || meta["other"] != nil {
		t.Fatalf("unexpected retry metadata %v", meta)
	}
	attachments, err := testAPI.store.ListThreadAttachments(ctx, user, threadID)
	if err != nil || len(attachments) != 4 {
		t.Fatalf("attachments %d %v", len(attachments), err)
	}
	setReceipt("delivered")
	b.must(200, "POST", path, req)
	b.must(200, "DELETE", "/api/v1/messages/"+id, nil)
	b.must(404, "POST", path, req)
	copies := retried["attachments"].([]any)
	if len(copies) != 2 {
		t.Fatalf("missing copies: %v", copies)
	}
	for i, expected := range []string{"one", "two"} {
		file := copies[i].(map[string]any)
		if file["id"] == files[i] || file["message_id"] != retried["id"] || b.must(200, "GET", str(file, "url"), nil)["_raw"] != expected {
			t.Fatalf("copy %d not independent of original: %v", i, file)
		}
	}
	// A file-only message cannot be retried as a partial message if
	// storage loses the second file. The first copy must be reclaimed.
	missing := map[string]any{"attachments": []string{upload("first.txt", "first"), upload("second.txt", "second")}}
	original := sub(b.must(201, "POST", ref+"/messages", missing), "message")
	id = str(original, "id")
	setReceipt("failed")
	last := original["attachments"].([]any)[1].(map[string]any)
	obj, err := testAPI.store.GetAttachment(ctx, user, uuidMust(t, str(last, "id")))
	if err != nil {
		t.Fatal(err)
	}
	if err := testAPI.blobs.Delete(ctx, obj.ObjectKey, obj.ObjectID); err != nil {
		t.Fatal(err)
	}
	b.must(502, "POST", "/api/v1/messages/"+id+"/retry", req)
	attachments, err = testAPI.store.ListThreadAttachments(ctx, user, threadID)
	if err != nil || len(attachments) != 4 {
		t.Fatalf("partial copy leaked: %d %v", len(attachments), err)
	}
	// A valid file-only message needs no placeholder text.
	only := sub(b.must(201, "POST", ref+"/messages", map[string]any{"attachments": []string{upload("notes.txt", "notes")}}), "message")
	id = str(only, "id")
	setReceipt("failed")
	fileOnly := sub(b.must(201, "POST", "/api/v1/messages/"+id+"/retry", req), "message")
	if fileOnly["body"] != "" || len(fileOnly["attachments"].([]any)) != 1 {
		t.Fatalf("file-only retry: %v", fileOnly)
	}
}

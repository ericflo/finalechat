package api

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ericflo/finalechat/internal/push"
)

func TestDevicePushTest(t *testing.T) {
	browser, agent := setup(t)
	uid := uuid.MustParse(str(sub(browser.must(200, "GET", "/api/v1/me", nil), "user"), "id"))
	private, public, err := push.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}
	_, receiver, err := push.GenerateVAPIDKeys()
	if err != nil {
		t.Fatal(err)
	}

	// Only loopback receives a payload. Bypass public subscription creation
	// here so its provider restrictions can stay in force.
	paths := make(chan string, 8)
	local := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		paths <- r.URL.Path
		w.WriteHeader(http.StatusCreated)
	}))
	defer local.Close()
	ctx := context.Background()
	add := func(owner uuid.UUID, name string) string {
		t.Helper()
		endpoint := local.URL + "/" + name
		sub, err := testAPI.store.UpsertPushSubscription(ctx, owner, endpoint, receiver, base64.RawURLEncoding.EncodeToString(make([]byte, 16)), name)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = testAPI.store.DeletePushSubscription(ctx, owner, endpoint) })
		return "/api/v1/push/subscriptions/" + sub.ID.String() + "/test"
	}
	other, err := testAPI.store.CreateUser(ctx, uuid.NewString()+"@test.invalid", "unused", "Other")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = testAPI.store.DeleteUser(ctx, other.ID) })
	phone := add(uid, "phone")
	add(uid, "tablet")
	foreign := add(other.ID, "foreign")
	agent.must(403, "POST", phone, nil)
	browser.must(503, "POST", phone, nil)

	old := testAPI.push
	testAPI.push = push.New(testAPI.store, testAPI.log, public, private, "mailto:test@example.com")
	defer func() { testAPI.push = old }()
	browser.must(404, "POST", foreign, nil)
	browser.must(404, "POST", "/api/v1/push/subscriptions/bad/test", nil)
	browser.must(404, "POST", "/api/v1/push/subscriptions/"+uuid.NewString()+"/test", nil)
	out := browser.must(202, "POST", phone, nil)
	wait, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	testAPI.push.Wait(wait)
	if wait.Err() != nil || len(paths) != 1 || <-paths != "/phone" || out["devices"] != float64(1) {
		t.Fatalf("expected the chosen phone to be the only recipient, got %v", out)
	}
}

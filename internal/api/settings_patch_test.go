package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/google/uuid"
)

func TestSettingsPatchUsesLatestStoredValues(t *testing.T) {
	setup(t)
	ctx := context.Background()
	user, err := testAPI.store.CreateUser(ctx, uuid.NewString()+"@test.invalid", "unused", "Settings")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = testAPI.store.DeleteUser(ctx, user.ID) })
	// Both clients authenticated with the same stale copy of the account.
	// Force their writes to land in order without relying on a race in CI.
	ctx = context.WithValue(ctx, principalKey, &principal{user: user})
	patch := func(body string, remote, notify bool) {
		t.Helper()
		req := httptest.NewRequest("PATCH", "/api/v1/settings", strings.NewReader(body)).WithContext(ctx)
		req.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		testAPI.handleUpdateSettings(w, req)
		if w.Code != http.StatusOK {
			t.Fatalf("PATCH %s: %d %s", body, w.Code, w.Body)
		}
		got, err := testAPI.store.GetUser(ctx, user.ID)
		if err != nil || got.Settings.RemoteMode != remote || got.Settings.NotifyAllMessages != notify {
			t.Fatalf("after PATCH %s: %+v, %v", body, got, err)
		}
	}
	patch(`{"notify_all_messages":true}`, false, true)
	patch(`{"remote_mode":true}`, true, true)
	patch(`{"notify_all_messages":null}`, true, true)
	patch(`{"notify_all_messages":false}`, true, false)
	patch(`{"remote_mode":false,"notify_all_messages":true}`, false, true)
}

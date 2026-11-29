package api

import (
	"net/http"
	"testing"

	"github.com/ericflo/finalechat/internal/control"
	"github.com/google/uuid"
)

// The connector list a signed-in page reads leaves out disconnected
// connectors, puts the ones online now first whatever their age, then the
// newest, and says of each whether it is online. (An account that held a
// hundred leftover connectors made the new-session button wait on every
// one of them, and a hundred disconnected ones could have pushed the live
// one off the end of the list.)
func TestConnectorListLeavesOutDisconnectedAndPutsOnlineFirst(t *testing.T) {
	b, a := setup(t)
	connect := func(name string) (string, *client) {
		grant := control.Grant{Key: "list-" + uuid.NewString(), Label: name, Scope: "project", Operations: []string{"settings.refresh"}, Classes: []string{"preference"}}
		out := a.must(201, "POST", "/api/v1/connectors", map[string]any{"name": name, "provider": "test", "requested_grants": []control.Grant{grant}, "connect": true})
		id := str(sub(out, "connector"), "id")
		// The account is shared by the package's tests and holds a hundred
		// connectors at most.
		t.Cleanup(func() { b.do("DELETE", "/api/v1/connectors/"+id, nil) })
		return id, &client{t: t, http: &http.Client{}, token: str(out, "secret")}
	}
	live, liveClient := connect("online, the oldest")
	gone, _ := connect("disconnected")
	older, _ := connect("offline")
	newer, _ := connect("offline, the newest")
	liveClient.must(200, "POST", "/api/v1/connectors/"+live+"/heartbeat", map[string]any{"instance": uuid.NewString()})
	b.must(200, "DELETE", "/api/v1/connectors/"+gone, nil)

	list, _ := b.must(200, "GET", "/api/v1/connectors", nil)["connectors"].([]any)
	at := map[string]int{}
	online := map[string]any{}
	for i, raw := range list {
		c, _ := raw.(map[string]any)
		if c["state"] == "revoked" {
			t.Errorf("a disconnected connector is listed: %v", c["name"])
		}
		at[str(c, "id")] = i + 1
		online[str(c, "id")] = c["online"]
	}
	if at[gone] != 0 {
		t.Errorf("the disconnected connector is listed at %d", at[gone])
	}
	if at[live] == 0 || at[older] == 0 || at[newer] == 0 {
		t.Fatalf("listed at: online %d, offline %d and %d (0 is missing), of %d", at[live], at[older], at[newer], len(list))
	}
	if at[live] > at[newer] || at[newer] > at[older] {
		t.Errorf("order: online at %d, the newer offline one at %d, the older at %d", at[live], at[newer], at[older])
	}
	if online[live] != true || online[older] != false || online[newer] != false {
		t.Errorf("online: %v for the live one, %v and %v for the others", online[live], online[older], online[newer])
	}
}

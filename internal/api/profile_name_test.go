package api

import (
	"strings"
	"testing"
)

func TestDisplayNameCountsCharacters(t *testing.T) {
	b, _ := setup(t)
	old := str(sub(b.must(200, "GET", "/api/v1/me", nil), "user"), "display_name")
	defer b.must(200, "PATCH", "/api/v1/me", map[string]any{"display_name": old})
	name := strings.Repeat("松", 80)
	out := b.must(200, "PATCH", "/api/v1/me", map[string]any{"display_name": name})
	if got := str(sub(out, "user"), "display_name"); got != name {
		t.Fatalf("changed display name: %q", got)
	}
	b.must(422, "PATCH", "/api/v1/me", map[string]any{"display_name": name + "a"})
}

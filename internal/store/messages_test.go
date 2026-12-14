package store

import (
	"strings"
	"testing"
)

func TestMessagePreview(t *testing.T) {
	msg := Message{
		ID: NewID(), Sender: SenderUser, Origin: OriginSession, Format: "markdown",
		Body: "> Earlier\n\nTry **again**", Meta: JSON{"finalechat.reply_to": "msg-123"},
	}
	check := func(m Message, files int, want string) {
		t.Helper()
		if got := previewFor(&m, files); got != want {
			t.Errorf("preview = %q, want %q", got, want)
		}
	}
	check(msg, 0, "Try again")
	check(msg, 2, "📎 2 attachments · Try again")
	m := msg
	m.Body = "> Earlier"
	check(m, 0, "Earlier")
	check(m, 1, "📎 Attachment")
	m.Body = "> Earlier\n> More\n\nTry again"
	check(m, 0, "Earlier More Try again")
	m = msg
	m.Origin = OriginToken
	check(m, 0, "Earlier Try again")
	m = msg
	m.Sender = SenderAgent
	check(m, 0, "Earlier Try again")
	m = msg
	m.Format = "text"
	check(m, 0, "> Earlier Try **again**")
	m = msg
	for _, id := range []any{nil, 42, "", m.ID.String(), "bad/source"} {
		m.Meta = JSON{"finalechat.reply_to": id}
		check(m, 0, "Earlier Try again")
	}
	m.Body = "## C# samples\n\n  > p95 > 30 ms\t-> **alert**"
	check(m, 0, "C# samples p95 > 30 ms -> alert")
	m.Body = strings.Repeat("猫", 161)
	check(m, 0, strings.Repeat("猫", 157)+"…")
}

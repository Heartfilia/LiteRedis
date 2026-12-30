package redis

import (
	"encoding/json"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	maxValueMatches = 20
	// Includes JSON escaping and the location, offset, and anchor. With the
	// environment key caps this bounds all match arrays to 4000/2000/400 KiB.
	maxValueMatchBytes = 4 << 10
)

// KMP over code points keeps counting linear, with no per-hit allocations
// after the excerpt cap, even when every character matches.
type valuePattern struct {
	caseSensitive bool
	query         []rune
	fallback      []int
}

func (p *valuePattern) fold(r rune) rune {
	if p.caseSensitive {
		return r
	}
	if r < utf8.RuneSelf {
		if 'a' <= r && r <= 'z' {
			return r - ('a' - 'A')
		}
		return r
	}
	// SimpleFold cycles through equivalent runes in ascending order. Use
	// the smallest member, including for mixed-width folds such as K and K.
	for {
		next := unicode.SimpleFold(r)
		if next <= r {
			return next
		}
		r = next
	}
}

func newValuePattern(query string, sensitive bool) *valuePattern {
	p := &valuePattern{caseSensitive: sensitive, query: []rune(query)}
	p.fallback = make([]int, len(p.query))
	for i, r := range p.query {
		p.query[i] = p.fold(r)
		if i != 0 {
			p.fallback[i] = p.advance(p.fallback[i-1], p.query[i])
		}
	}
	return p
}

func (p *valuePattern) advance(n int, r rune) int {
	for n > 0 && p.query[n] != r {
		n = p.fallback[n-1]
	}
	if p.query[n] == r {
		n++
	}
	return n
}

type valueMatches struct {
	row     *ValueSearchRow
	pattern *valuePattern
	used    int
	full    bool
}

// Search each real field independently. IDs, synthetic check marks and list
// indices describe where a match was found and are never themselves searched.
func (m *valueMatches) searchPair(identity, value string) {
	var anchor string
	find := func(kind, location, text string) {
		p := m.pattern
		n, position := 0, 0
		for i, r := range text {
			position++
			n = p.advance(n, p.fold(r))
			if n != len(p.query) {
				continue
			}
			n = 0 // Count non-overlapping matches.
			m.row.MatchCount++
			if m.full || m.row.MatchCount > maxValueMatches {
				continue
			}
			if anchor == "" {
				anchor = searchAnchor(identity, value)
			}
			end := i + utf8.RuneLen(r)
			start := end
			for range p.query {
				_, width := utf8.DecodeLastRuneInString(text[:start])
				start -= width
			}
			m.keep(ValueSearchMatch{
				Kind: kind, Location: searchExcerpt(location, 64, false), Anchor: anchor,
				Offset: position - len(p.query) + 1,
				Before: searchExcerpt(text[:start], 28, true), Match: text[start:end],
				After: searchExcerpt(text[end:], 42, false),
			})
		}
	}
	switch m.row.Type {
	case "string":
		find("text", "", value)
	case "hash":
		find("field", "", identity)
		find("value", identity, value)
	case "list":
		find("index", identity, value)
	case "set":
		find("member", "", identity)
	case "zset":
		find("member", value, identity)
		find("score", identity, value)
	case "stream":
		id, field, _ := strings.Cut(identity, " / ")
		find("stream_field", id, field)
		find("stream_value", identity, value)
	}
}

func (m *valueMatches) keep(hit ValueSearchMatch) {
	// All fields are strings or integers. The first hit always fits the
	// query and context limits, even with six-byte JSON escape sequences.
	encoded, _ := json.Marshal(hit)
	if m.used+len(encoded)+2 > maxValueMatchBytes {
		m.full = true // Keep a contiguous prefix even if later hits are smaller.
		return
	}
	m.used += len(encoded) + 1
	if m.row.MatchCount == 1 {
		m.row.State = "match"
		m.row.ValueSearchMatch = hit
	} else {
		m.row.Additional = append(m.row.Additional, hit)
	}
}

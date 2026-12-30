// Two disposable, loopback-only endpoints for the desktop acceptance checklist.
// Run with go run ./testdata/shared-sessions. No LiteRedis config is loaded.
package main

import (
	"fmt"
	"os"
	"os/signal"
	"time"

	"github.com/alicebob/miniredis/v2"
)

func main() {
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt)
	defer signal.Stop(stop)
	var servers []*miniredis.Miniredis
	for _, name := range []string{"A", "B"} {
		s := miniredis.NewMiniRedis()
		if err := s.StartAddr("127.0.0.1:0"); err != nil {
			panic(err)
		}
		defer s.Close()
		servers = append(servers, s)
		for _, db := range []int{0, 2, 5} {
			seed(s.DB(db), fmt.Sprintf("%s/DB%d", name, db))
		}
		fmt.Printf("%s %s (DB 0, 2, 5)\n", name, s.Addr())
	}
	fmt.Println("Disposable data only. Press Ctrl+C to stop both servers.")
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-stop:
			return
		case <-ticker.C:
			for _, s := range servers {
				s.FastForward(time.Second)
			}
		}
	}
}

func seed(db *miniredis.RedisDB, label string) {
	must := func(err error) {
		if err != nil {
			panic(err)
		}
	}
	must(db.Set("demo:string", label))
	// Keep demo:* stable for previous acceptance checks. This separate String
	// exercises nested paths, repeated text, emoji, escapes and a large integer.
	must(db.Set("json:profile", fmt.Sprintf(`{"server":%q,"id":9223372036854775807,"users":[{"address":{"city":"🙂上海市"}},{"address":{"city.name":"上海外滩"}}],"escaped":"\u4e0a\u6d77"}`, label)))
	// Same document in four different row types, including duplicate List items.
	member := fmt.Sprintf(`{"server":%q,"id":9223372036854775807,"users":[{"city":"🙂上海市"},{"city.name":"上海外滩"}]}`, label)
	db.HSet("members:hash", "profile", member, "plain", "plain text")
	_, err := db.Push("members:list", member, "other", member)
	must(err)
	_, err = db.SetAdd("members:set", member, "other")
	must(err)
	_, err = db.ZAdd("members:zset", 42, member)
	must(err)
	// Identical payloads in different fields and entries must remain distinct.
	_, err = db.XAdd("events:stream", "1-0", []string{"body", member, "payload / copy", member})
	must(err)
	_, err = db.XAdd("events:stream", "2-0", []string{"body", member, "note", "plain text"})
	must(err)
	must(db.Set("demo:ttl", label))
	db.SetTTL("demo:ttl", time.Hour)
	db.HSet("demo:hash", "source", label, "count", "10")
	rows := make([]string, 600)
	for i := range rows {
		rows[i] = fmt.Sprintf("%s item %03d", label, i)
	}
	rows[0], rows[2] = label+" duplicate", label+" duplicate"
	_, err = db.Push("demo:list", rows...)
	must(err)
	_, err = db.SetAdd("demo:set", label, "sample")
	must(err)
	_, err = db.ZAdd("demo:zset", 42, label)
	must(err)
	_, err = db.XAdd("demo:stream", "1-0", []string{"source", label, "count", "10"})
	must(err)
}

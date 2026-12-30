package config

import (
	"encoding/json"
	"errors"
	"os"
	"strings"
	"sync"
	"time"
)

const maxOperationHistoryRecords = 500

// OperationRecord intentionally contains metadata only. It never stores key
// names, values, command text, connection addresses or credentials.
type OperationRecord struct {
	ID             string    `json:"id"`
	At             time.Time `json:"at"`
	Kind           string    `json:"kind"`
	ConnID         string    `json:"conn_id"`
	ConnName       string    `json:"conn_name,omitempty"`
	DB             int       `json:"db"`
	TargetConnID   string    `json:"target_conn_id,omitempty"`
	TargetConnName string    `json:"target_conn_name,omitempty"`
	TargetDB       int       `json:"target_db,omitempty"`
	Total          int       `json:"total"`
	Succeeded      int       `json:"succeeded"`
	Skipped        int       `json:"skipped"`
	Failed         int       `json:"failed"`
	Status         string    `json:"status"`
	Code           string    `json:"code,omitempty"`
}

type OperationRecordQuery struct {
	ConnID string `json:"conn_id,omitempty"`
	DB     int    `json:"db"` // -1 means all DBs
	Kind   string `json:"kind,omitempty"`
	Status string `json:"status,omitempty"`
	From   string `json:"from,omitempty"` // RFC3339 or RFC3339Nano
	To     string `json:"to,omitempty"`
	Limit  int    `json:"limit"`
	Offset int    `json:"offset"`
}

type OperationRecordPage struct {
	Records []OperationRecord `json:"records"`
	Total   int               `json:"total"`
}

var operationHistoryMu sync.Mutex

func operationHistoryLocation() (string, error) {
	// Tests already isolate the config store by overriding configPath. Keep the
	// operation history alongside that temporary store without touching HOME.
	if configPath != "" {
		return configPath + ".operations.json", nil
	}
	return OperationHistoryPath()
}

func readOperationHistoryFile(path string) ([]OperationRecord, error) {
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return []OperationRecord{}, nil
	}
	if err != nil {
		return nil, err
	}
	if len(strings.TrimSpace(string(data))) == 0 {
		return []OperationRecord{}, nil
	}
	var records []OperationRecord
	if err := json.Unmarshal(data, &records); err != nil {
		return nil, err
	}
	if records == nil {
		records = []OperationRecord{}
	}
	return records, nil
}

func withOperationHistory(fn func(string, *[]OperationRecord) error) error {
	operationHistoryMu.Lock()
	defer operationHistoryMu.Unlock()
	path, err := operationHistoryLocation()
	if err != nil {
		return err
	}
	unlock, err := lockSidecar(path+".lock", 3*time.Second)
	if err != nil {
		return err
	}
	defer unlock()
	records, err := readOperationHistoryFile(path)
	if err != nil {
		return err
	}
	return fn(path, &records)
}

func saveOperationHistory(path string, records []OperationRecord) error {
	data, err := json.MarshalIndent(records, "", "  ")
	if err != nil {
		return err
	}
	return AtomicWriteFile(path, data, 0600)
}

func normalizeOperationRecord(record OperationRecord) (OperationRecord, error) {
	if strings.TrimSpace(record.Kind) == "" {
		return record, errors.New("operation kind is required")
	}
	if strings.TrimSpace(record.Status) == "" {
		return record, errors.New("operation status is required")
	}
	if record.At.IsZero() {
		record.At = time.Now()
	}
	if record.ID == "" {
		record.ID = record.At.UTC().Format("20060102T150405.000000000Z")
	}
	if record.DB < 0 {
		record.DB = 0
	}
	if record.TargetDB < 0 {
		record.TargetDB = 0
	}
	if record.Total < 0 || record.Succeeded < 0 || record.Skipped < 0 || record.Failed < 0 {
		return record, errors.New("operation counts must be non-negative")
	}
	return record, nil
}

// AppendOperationRecord writes best-effort-safe metadata under an interprocess
// lock. The oldest records are discarded once the bounded history is full.
func AppendOperationRecord(record OperationRecord) error {
	record, err := normalizeOperationRecord(record)
	if err != nil {
		return err
	}
	return withOperationHistory(func(path string, records *[]OperationRecord) error {
		*records = append(*records, record)
		if len(*records) > maxOperationHistoryRecords {
			*records = (*records)[len(*records)-maxOperationHistoryRecords:]
		}
		return saveOperationHistory(path, *records)
	})
}

func parseOperationTime(value string) (time.Time, error) {
	if strings.TrimSpace(value) == "" {
		return time.Time{}, nil
	}
	return time.Parse(time.RFC3339Nano, value)
}

// GetOperationRecords returns newest records first after applying bounded
// local filters. Invalid filters return an error instead of silently widening
// the search.
func GetOperationRecords(query OperationRecordQuery) (OperationRecordPage, error) {
	from, err := parseOperationTime(query.From)
	if err != nil {
		return OperationRecordPage{}, err
	}
	to, err := parseOperationTime(query.To)
	if err != nil {
		return OperationRecordPage{}, err
	}
	if query.DB < -1 {
		return OperationRecordPage{}, errors.New("invalid database filter")
	}
	if query.Limit <= 0 || query.Limit > 200 {
		query.Limit = 50
	}
	if query.Offset < 0 {
		query.Offset = 0
	}
	var records []OperationRecord
	err = withOperationHistory(func(_ string, stored *[]OperationRecord) error {
		records = append([]OperationRecord{}, (*stored)...)
		return nil
	})
	if err != nil {
		return OperationRecordPage{}, err
	}
	filtered := make([]OperationRecord, 0, len(records))
	for i := len(records) - 1; i >= 0; i-- {
		record := records[i]
		if query.ConnID != "" && record.ConnID != query.ConnID {
			continue
		}
		if query.DB >= 0 && record.DB != query.DB {
			continue
		}
		if query.Kind != "" && record.Kind != query.Kind {
			continue
		}
		if query.Status != "" && record.Status != query.Status {
			continue
		}
		if !from.IsZero() && record.At.Before(from) {
			continue
		}
		if !to.IsZero() && record.At.After(to) {
			continue
		}
		filtered = append(filtered, record)
	}
	page := OperationRecordPage{Total: len(filtered), Records: []OperationRecord{}}
	if query.Offset >= len(filtered) {
		return page, nil
	}
	end := query.Offset + query.Limit
	if end > len(filtered) {
		end = len(filtered)
	}
	page.Records = filtered[query.Offset:end]
	return page, nil
}

func ClearOperationRecords() error {
	return withOperationHistory(func(path string, records *[]OperationRecord) error {
		if len(*records) == 0 {
			return nil
		}
		return saveOperationHistory(path, []OperationRecord{})
	})
}

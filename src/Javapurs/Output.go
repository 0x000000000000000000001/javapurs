package Javapurs_Output

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"gopurs/output/gopurs_runtime"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
)

const (
	manifestName = ".javapurs-manifest.json"
	workName     = ".javapurs-work"
)

type OutputForeignBinding struct {
	JavaName string `json:"javaName"`
	Name     string `json:"name"`
	Retained bool   `json:"retained"`
}

type OutputSourceLocation struct {
	Origin   string
	Path     string
	RealPath gopurs_runtime.Value
}

type OutputForeignReport struct {
	AdjacentJava   string
	Bindings       []OutputForeignBinding
	FragmentSha256 gopurs_runtime.Value
	ModuleName     string
	ModuleSource   OutputSourceLocation
	Resolution     string
	SelectedJava   gopurs_runtime.Value
	Status         string
	Verification   string
}

type manifestState struct {
	bytes []byte
	files map[string]string
}

type Output struct {
	directory string
	work      string
	files     map[string]string
	foreign   map[string]any
	previous  manifestState
	closed    bool
}

type journalChange struct {
	Name   string  `json:"name"`
	Before *string `json:"before"`
	After  *string `json:"after"`
}

type journalData struct {
	State          string          `json:"state"`
	Changes        []journalChange `json:"changes"`
	ManifestBefore *string         `json:"manifestBefore"`
	ManifestAfter  string          `json:"manifestAfter"`
}

func shaHex(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func marshalPretty(v any) []byte {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		panic(err)
	}
	return append(b, '\n')
}

func validName(name string) bool {
	if !strings.HasSuffix(name, ".java") {
		return false
	}
	if filepath.Base(name) != name {
		return false
	}
	return !strings.ContainsAny(name, "\\\x00")
}

func validHash(v string) bool {
	if len(v) != 64 {
		return false
	}
	for i := 0; i < 64; i++ {
		c := v[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func launcherLast(changes []journalChange) []journalChange {
	out := make([]journalChange, 0, len(changes))
	var launcher []journalChange
	for _, c := range changes {
		if c.Name == "MainRun.java" {
			launcher = append(launcher, c)
		} else {
			out = append(out, c)
		}
	}
	return append(out, launcher...)
}

func fileBytes(file string) []byte {
	info, err := os.Lstat(file)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ENOENT) {
			return nil
		}
		panic(err)
	}
	if !info.Mode().IsRegular() {
		panic(fmt.Errorf("Expected a regular file, preserving %s", file))
	}
	data, err := os.ReadFile(file)
	if err != nil {
		panic(err)
	}
	return data
}

func readManifest(file string) manifestState {
	data := fileBytes(file)
	if data == nil {
		return manifestState{bytes: nil, files: map[string]string{}}
	}
	var raw map[string]any
	if err := json.Unmarshal(data, &raw); err != nil {
		panic(fmt.Errorf("Invalid JSON in %s: %w", file, err))
	}
	ver, ok := raw["version"].(float64)
	if !ok || ver != 1 {
		panic(fmt.Errorf("Invalid Java output manifest: %s", file))
	}
	filesRaw, ok := raw["files"].(map[string]any)
	if !ok {
		panic(fmt.Errorf("Invalid Java output manifest: %s", file))
	}
	files := make(map[string]string, len(filesRaw))
	for k, v := range filesRaw {
		s, ok := v.(string)
		if !ok || !validName(k) || !validHash(s) {
			panic(fmt.Errorf("Invalid Java output manifest: %s", file))
		}
		files[k] = s
	}
	return manifestState{bytes: data, files: files}
}

func canonical(file string) string {
	rp, err := filepath.EvalSymlinks(file)
	if err == nil {
		return rp
	}
	if !errors.Is(err, os.ErrNotExist) && !errors.Is(err, syscall.ENOENT) && !errors.Is(err, syscall.ENOTDIR) {
		panic(err)
	}
	parent := filepath.Dir(file)
	if parent == file {
		panic(err)
	}
	return filepath.Join(canonical(parent), filepath.Base(file))
}

func containsPath(parent, child string) bool {
	rel, err := filepath.Rel(parent, child)
	if err != nil {
		return false
	}
	return rel == "." || rel == "" || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel))
}

func ValidatePaths(input string, output string) {
	aAbs, err := filepath.Abs(input)
	if err != nil {
		panic(err)
	}
	bAbs, err := filepath.Abs(output)
	if err != nil {
		panic(err)
	}
	a := canonical(aAbs)
	b := canonical(bAbs)
	if (containsPath(a, b) && !containsPath(filepath.Join(a, "java"), b)) || containsPath(b, a) {
		panic(fmt.Errorf("TAST input and Java output must not overlap outside <input>/java: %s / %s", a, b))
	}
}

func atomicWrite(file string, data []byte, scratch string) {
	if err := os.WriteFile(scratch, data, 0o644); err != nil {
		panic(err)
	}
	if err := os.Rename(scratch, file); err != nil {
		panic(err)
	}
}

func removeWork(session *Output) {
	_ = os.RemoveAll(session.work)
	session.closed = true
}

func readJournal(session *Output) *journalData {
	jPath := filepath.Join(session.work, "journal.json")
	data := fileBytes(jPath)
	if data == nil {
		return nil
	}
	var j journalData
	if err := json.Unmarshal(data, &j); err != nil {
		panic(fmt.Errorf("Invalid JSON in %s: %w", jPath, err))
	}
	if (j.State != "publishing" && j.State != "committed") || !validHash(j.ManifestAfter) {
		panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
	}
	if j.ManifestBefore != nil && !validHash(*j.ManifestBefore) {
		panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
	}
	seen := make(map[string]struct{}, len(j.Changes))
	for _, c := range j.Changes {
		if !validName(c.Name) {
			panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
		}
		if c.Before != nil && !validHash(*c.Before) {
			panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
		}
		if c.After != nil && !validHash(*c.After) {
			panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
		}
		if _, dup := seen[c.Name]; dup {
			panic(fmt.Errorf("Invalid Java output journal: %s", session.work))
		}
		seen[c.Name] = struct{}{}
	}
	return &j
}

func rollback(session *Output, journal *journalData) {
	afterManifest := journal.ManifestAfter
	changes := append(launcherLast(journal.Changes), journalChange{
		Name:   manifestName,
		Before: journal.ManifestBefore,
		After:  &afterManifest,
	})
	hasLauncher := false
	for _, c := range journal.Changes {
		if c.Name == "MainRun.java" {
			hasLauncher = true
		}
	}
	for _, c := range changes {
		file := filepath.Join(session.directory, c.Name)
		cur := fileBytes(file)
		if cur != nil {
			h := shaHex(cur)
			matchBefore := c.Before != nil && h == *c.Before
			matchAfter := c.After != nil && h == *c.After
			if !matchBefore && !matchAfter {
				panic(fmt.Errorf("Java recovery conflict; preserving edited file %s. Journal: %s", file, session.work))
			}
		}
		if c.Before != nil {
			backup := fileBytes(filepath.Join(session.work, "backup", c.Name))
			if backup == nil || shaHex(backup) != *c.Before {
				panic(fmt.Errorf("Missing or changed Java recovery backup: %s", c.Name))
			}
		}
	}
	if hasLauncher {
		_ = os.Remove(filepath.Join(session.directory, "MainRun.java"))
	}
	for _, c := range changes {
		file := filepath.Join(session.directory, c.Name)
		if c.Before == nil {
			_ = os.Remove(file)
		} else {
			data, err := os.ReadFile(filepath.Join(session.work, "backup", c.Name))
			if err != nil {
				panic(err)
			}
			atomicWrite(file, data, filepath.Join(session.work, "restore.tmp"))
		}
	}
}

func recoverWork(directory, work string) {
	ownerFile := filepath.Join(work, "owner.json")
	ownerBytes := fileBytes(ownerFile)
	if ownerBytes == nil {
		panic(fmt.Errorf("Invalid Java output owner in %s", work))
	}
	var owner struct {
		Pid int `json:"pid"`
	}
	if err := json.Unmarshal(ownerBytes, &owner); err != nil || owner.Pid <= 0 {
		panic(fmt.Errorf("Invalid Java output owner in %s", work))
	}
	if err := syscall.Kill(owner.Pid, 0); err == nil {
		panic(fmt.Errorf("Java output is busy (pid %d): %s", owner.Pid, work))
	} else if !errors.Is(err, syscall.ESRCH) {
		panic(err)
	}
	session := &Output{directory: directory, work: work}
	journal := readJournal(session)
	if journal != nil && journal.State == "publishing" {
		rollback(session, journal)
	}
	removeWork(session)
	fmt.Fprintf(os.Stderr, "[javapurs] Recovered interrupted Java generation in %s\n", directory)
}

func Begin(directory string) *Output {
	absDir, err := filepath.Abs(directory)
	if err != nil {
		panic(err)
	}
	if err := os.MkdirAll(absDir, 0o755); err != nil {
		panic(err)
	}
	work := filepath.Join(absDir, workName)
	if info, err := os.Lstat(work); err == nil {
		if !info.IsDir() {
			panic(fmt.Errorf("Invalid Java work directory: %s", work))
		}
		recoverWork(absDir, work)
	}
	if err := os.Mkdir(work, 0o755); err != nil {
		panic(err)
	}
	session := &Output{
		directory: absDir,
		work:      work,
		files:     map[string]string{},
		foreign:   map[string]any{},
		closed:    false,
	}
	defer func() {
		if rec := recover(); rec != nil {
			removeWork(session)
			panic(rec)
		}
	}()
	if err := os.WriteFile(filepath.Join(work, "owner.json"), marshalPretty(map[string]int{"pid": os.Getpid()}), 0o644); err != nil {
		panic(err)
	}
	session.previous = readManifest(filepath.Join(absDir, manifestName))
	if err := os.Mkdir(filepath.Join(work, "stage"), 0o755); err != nil {
		panic(err)
	}
	if err := os.Mkdir(filepath.Join(work, "backup"), 0o755); err != nil {
		panic(err)
	}
	return session
}

func WriteJava(session *Output, name string, source string) {
	if session.closed || !validName(name) {
		panic(fmt.Errorf("Invalid Java output file: %s", name))
	}
	digest := shaHex([]byte(source))
	if prev, ok := session.files[name]; ok && prev != digest {
		panic(fmt.Errorf("Conflicting generated Java files: %s", name))
	}
	if err := os.WriteFile(filepath.Join(session.work, "stage", name), []byte(source), 0o644); err != nil {
		panic(err)
	}
	session.files[name] = digest
}

func nullableStrJSON(v gopurs_runtime.Value) any {
	if v.Type == gopurs_runtime.TypeString {
		return v.StrVal()
	}
	return nil
}

func RecordForeign(session *Output, report OutputForeignReport) {
	if session.closed {
		panic(errors.New("Java output is closed"))
	}
	var selectedJava any = nil
	if report.SelectedJava.Type == gopurs_runtime.TypeString {
		var loc map[string]any
		if err := json.Unmarshal([]byte(report.SelectedJava.StrVal()), &loc); err == nil {
			selectedJava = loc
		}
	}
	bindings := report.Bindings
	if bindings == nil {
		bindings = []OutputForeignBinding{}
	}
	session.foreign[report.ModuleName] = map[string]any{
		"moduleName": report.ModuleName,
		"moduleSource": map[string]any{
			"path":     report.ModuleSource.Path,
			"realPath": nullableStrJSON(report.ModuleSource.RealPath),
			"origin":   report.ModuleSource.Origin,
		},
		"adjacentJava":   report.AdjacentJava,
		"selectedJava":   selectedJava,
		"fragmentSha256": nullableStrJSON(report.FragmentSha256),
		"resolution":     report.Resolution,
		"status":         report.Status,
		"bindings":       bindings,
		"verification":   report.Verification,
	}
}

func ReportWritten(directory string) {
	fmt.Fprintf(os.Stderr, "[javapurs] FFI report: %s (ffi; binding coverage not checked)\n", filepath.Join(directory, manifestName))
}

func Commit(session *Output) {
	if session.closed {
		panic(errors.New("Java output is closed"))
	}
	fileNames := make([]string, 0, len(session.files))
	for k := range session.files {
		fileNames = append(fileNames, k)
	}
	sort.Strings(fileNames)
	sortedFiles := make(map[string]string, len(session.files))
	for _, k := range fileNames {
		sortedFiles[k] = session.files[k]
	}

	modNames := make([]string, 0, len(session.foreign))
	for k := range session.foreign {
		modNames = append(modNames, k)
	}
	sort.Strings(modNames)
	ffiMods := make([]any, 0, len(modNames))
	for _, k := range modNames {
		ffiMods = append(ffiMods, session.foreign[k])
	}

	manifestObj := map[string]any{
		"version": 1,
		"files":   sortedFiles,
		"ffi": map[string]any{
			"version": 1,
			"modules": ffiMods,
		},
	}
	manifestBytes := marshalPretty(manifestObj)

	nameSet := make(map[string]struct{}, len(session.previous.files)+len(sortedFiles)+1)
	for k := range session.previous.files {
		nameSet[k] = struct{}{}
	}
	for k := range sortedFiles {
		nameSet[k] = struct{}{}
	}
	if _, hasLauncher := session.files["MainRun.java"]; !hasLauncher {
		if _, err := os.Lstat(filepath.Join(session.directory, "MainRun.java")); err == nil {
			nameSet["MainRun.java"] = struct{}{}
		}
	}
	allNames := make([]string, 0, len(nameSet))
	for k := range nameSet {
		allNames = append(allNames, k)
	}
	sort.Strings(allNames)

	changes := make([]journalChange, 0)
	for _, name := range allNames {
		file := filepath.Join(session.directory, name)
		data := fileBytes(file)
		var before *string
		if data != nil {
			h := shaHex(data)
			before = &h
		}
		var after *string
		if h, ok := sortedFiles[name]; ok {
			hc := h
			after = &hc
		}
		owned, isOwned := session.previous.files[name]
		if before != nil {
			if isOwned {
				if *before != owned {
					panic(fmt.Errorf("Java output conflict; preserving edited generated file %s", file))
				}
			} else if after == nil || *before != *after {
				panic(fmt.Errorf("Java output conflict; preserving unowned file %s", file))
			}
		}
		same := (before == nil && after == nil) || (before != nil && after != nil && *before == *after)
		if same && name != "MainRun.java" {
			continue
		}
		if data != nil {
			if err := os.WriteFile(filepath.Join(session.work, "backup", name), data, 0o644); err != nil {
				panic(err)
			}
		}
		changes = append(changes, journalChange{Name: name, Before: before, After: after})
	}

	oldManifest := fileBytes(filepath.Join(session.directory, manifestName))
	sameManifest := (oldManifest == nil && session.previous.bytes == nil) ||
		(oldManifest != nil && session.previous.bytes != nil && bytes.Equal(oldManifest, session.previous.bytes))
	if !sameManifest {
		panic(fmt.Errorf("Java output manifest changed during generation: %s", session.directory))
	}
	if oldManifest != nil {
		if err := os.WriteFile(filepath.Join(session.work, "backup", manifestName), oldManifest, 0o644); err != nil {
			panic(err)
		}
	}

	var manifestBefore *string
	if oldManifest != nil {
		h := shaHex(oldManifest)
		manifestBefore = &h
	}
	journal := journalData{
		State:          "publishing",
		Changes:        changes,
		ManifestBefore: manifestBefore,
		ManifestAfter:  shaHex(manifestBytes),
	}
	atomicWrite(filepath.Join(session.work, "journal.json"), marshalPretty(journal), filepath.Join(session.work, "journal.tmp"))

	for _, c := range changes {
		if c.Name == "MainRun.java" && c.Before != nil {
			if err := os.Remove(filepath.Join(session.directory, "MainRun.java")); err != nil {
				panic(err)
			}
		}
	}
	for _, c := range launcherLast(changes) {
		file := filepath.Join(session.directory, c.Name)
		if c.After == nil {
			_ = os.Remove(file)
		} else {
			if err := os.Rename(filepath.Join(session.work, "stage", c.Name), file); err != nil {
				panic(err)
			}
		}
	}
	atomicWrite(filepath.Join(session.directory, manifestName), manifestBytes, filepath.Join(session.work, "manifest.tmp"))
	journal.State = "committed"
	atomicWrite(filepath.Join(session.work, "journal.json"), marshalPretty(journal), filepath.Join(session.work, "journal.tmp"))
}

func Close(session *Output) {
	if session.closed {
		return
	}
	journal := readJournal(session)
	if journal != nil && journal.State == "publishing" {
		rollback(session, journal)
	}
	removeWork(session)
}

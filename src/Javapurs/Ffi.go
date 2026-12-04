package Javapurs_Ffi

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"gopurs/output/gopurs_runtime"
	"os"
	"path/filepath"
	"strings"
	"syscall"
)

type ForeignBinding struct {
	JavaName string `json:"javaName"`
	Name     string `json:"name"`
	Retained bool   `json:"retained"`
}

type SourceLocation struct {
	Origin   string               `json:"origin"`
	Path     string               `json:"path"`
	RealPath gopurs_runtime.Value `json:"-"`
}

type ForeignReport struct {
	AdjacentJava   string               `json:"adjacentJava"`
	Bindings       []ForeignBinding     `json:"bindings"`
	FragmentSha256 gopurs_runtime.Value `json:"-"`
	ModuleName     string               `json:"moduleName"`
	ModuleSource   SourceLocation       `json:"moduleSource"`
	Resolution     string               `json:"resolution"`
	SelectedJava   gopurs_runtime.Value `json:"-"`
	Status         string               `json:"status"`
	Verification   string               `json:"verification"`
}

func makeLocation(file string) (SourceLocation, map[string]any) {
	abs, err := filepath.Abs(file)
	if err != nil {
		abs = file
	}
	cwd, _ := os.Getwd()
	rel, err := filepath.Rel(cwd, abs)
	inside := err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) && !filepath.IsAbs(rel)
	origin := "external"
	if inside {
		first := strings.Split(rel, string(filepath.Separator))[0]
		if first == ".spago" || first == "spago.d" {
			origin = "spago"
		} else {
			origin = "workspace"
		}
	}
	var realVal gopurs_runtime.Value
	var realJSON any = nil
	rp, err := filepath.EvalSymlinks(abs)
	if err == nil {
		realVal = gopurs_runtime.Str(rp)
		realJSON = rp
	} else if !errors.Is(err, os.ErrNotExist) && !errors.Is(err, syscall.ENOENT) && !errors.Is(err, syscall.ENOTDIR) {
		panic(err)
	}
	loc := SourceLocation{
		Origin:   origin,
		Path:     abs,
		RealPath: realVal,
	}
	locMap := map[string]any{
		"path":     abs,
		"realPath": realJSON,
		"origin":   origin,
	}
	return loc, locMap
}

func quoteJSON(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

func unwrapNullableString(v gopurs_runtime.Value) (string, bool) {
	if v.Type == gopurs_runtime.TypeString {
		return v.StrVal(), true
	}
	return "", false
}

func DescribeImpl(moduleName string, modulePath string, bindings []ForeignBinding, status string, selected gopurs_runtime.Value, source gopurs_runtime.Value) ForeignReport {
	moduleSource, _ := makeLocation(modulePath)
	adjRaw := modulePath
	if strings.HasSuffix(adjRaw, ".purs") {
		adjRaw = adjRaw[:len(adjRaw)-5] + ".java"
	}
	adjacentJava, err := filepath.Abs(adjRaw)
	if err != nil {
		adjacentJava = adjRaw
	}

	var selectedJavaVal gopurs_runtime.Value
	var selectedLoc *SourceLocation
	resolution := "not-found"
	if selStr, ok := unwrapNullableString(selected); ok {
		loc, locMap := makeLocation(selStr)
		selectedLoc = &loc
		rawLoc, _ := json.Marshal(locMap)
		selectedJavaVal = gopurs_runtime.Str(string(rawLoc))
		if loc.Path == adjacentJava {
			resolution = "adjacent"
		} else {
			resolution = "search"
		}
	}

	var fragmentSha256Val gopurs_runtime.Value
	if srcStr, ok := unwrapNullableString(source); ok {
		sum := sha256.Sum256([]byte(srcStr))
		fragmentSha256Val = gopurs_runtime.Str(hex.EncodeToString(sum[:]))
	}

	if bindings == nil {
		bindings = []ForeignBinding{}
	}

	if len(bindings) > 0 || selectedLoc != nil {
		selection := "expected adjacent " + quoteJSON(adjacentJava)
		if selectedLoc != nil {
			selection = fmt.Sprintf("%s (%s, %s)", quoteJSON(selectedLoc.Path), resolution, selectedLoc.Origin)
		}
		names := make([]string, len(bindings))
		for i, b := range bindings {
			names[i] = b.Name
		}
		bindingList := "none"
		if len(names) > 0 {
			bindingList = strings.Join(names, ", ")
		}
		fmt.Fprintf(os.Stderr, "[javapurs] FFI %s: %s; source %s (%s); Java %s; bindings %s; coverage not checked\n",
			moduleName, status, quoteJSON(moduleSource.Path), moduleSource.Origin, selection, bindingList)
	}

	return ForeignReport{
		AdjacentJava:   adjacentJava,
		Bindings:       bindings,
		FragmentSha256: fragmentSha256Val,
		ModuleName:     moduleName,
		ModuleSource:   moduleSource,
		Resolution:     resolution,
		SelectedJava:   selectedJavaVal,
		Status:         status,
		Verification:   "not-checked",
	}
}

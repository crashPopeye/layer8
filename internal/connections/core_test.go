package connections

import (
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestCoreNamesNoThirdPartyService(t *testing.T) {
	isTest := regexp.MustCompile(`(_test\.go|\.test\.tsx?)$`)
	root := filepath.Join("..", "..")
	var files []string
	for _, dir := range []string{"internal/connections", "internal/daemon", "internal/ui", "app/src/plugins"} {
		err := filepath.WalkDir(filepath.Join(root, dir), func(path string, d fs.DirEntry, err error) error {
			if err == nil && !d.IsDir() && !isTest.MatchString(path) {
				files = append(files, path)
			}
			return err
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	files = append(files, filepath.Join(root, "app/src/shell/Connections.tsx"))
	for _, f := range files {
		data, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(strings.ToLower(string(data)), "linear") {
			t.Errorf("%s names Linear; plugins bring their own connections", f)
		}
	}
}

package ui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"os"
	"regexp"
	"slices"
	"strings"

	"github.com/crashPopeye/layer8/internal/tree"
)

const maxDownload = 1 << 20

var (
	githubSource = regexp.MustCompile(`^([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+)(?:@([A-Za-z0-9_./-]+))?$`)
	listedName   = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)
	listedID     = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

// Installed records which source a plugin came from, at what version, its listing name and the connection it declares.
type Installed struct {
	Source     string      `json:"source"`
	Version    string      `json:"version"`
	Name       string      `json:"name,omitempty"`
	Connection *Connection `json:"connection,omitempty"`
}

// Connection is the service a plugin's listing declares; layer8 signs the user in to it.
type Connection struct {
	Title string `json:"title"`
	API   string `json:"api"`
	OAuth struct {
		ClientID     string `json:"clientId"`
		AuthorizeURL string `json:"authorizeUrl"`
		TokenURL     string `json:"tokenUrl"`
		RevokeURL    string `json:"revokeUrl,omitempty"`
		Scopes       string `json:"scopes,omitempty"`
	} `json:"oauth"`
}

func (c *Connection) validate() error {
	if c == nil {
		return nil
	}
	if c.OAuth.ClientID == "" {
		return errors.New("connection needs an oauth clientId")
	}
	urls := map[string]string{"api": c.API, "authorizeUrl": c.OAuth.AuthorizeURL, "tokenUrl": c.OAuth.TokenURL}
	if c.OAuth.RevokeURL != "" {
		urls["revokeUrl"] = c.OAuth.RevokeURL
	}
	for _, field := range slices.Sorted(maps.Keys(urls)) {
		if u, err := url.Parse(urls[field]); err != nil || u.Scheme != "https" || u.Host == "" {
			return fmt.Errorf("connection %s %q must be an https:// URL", field, urls[field])
		}
	}
	return nil
}

type index struct {
	Name    string    `json:"name"`
	Plugins []listing `json:"plugins"`
	url     string
	err     error
}

type listing struct {
	ID          string      `json:"id"`
	Connection  *Connection `json:"connection"`
	Name        string      `json:"name"`
	Description string      `json:"description"`
	Version     string      `json:"version"`
	File        string      `json:"file"`
}

// indexURL maps a source, owner/repo[@ref] or an https URL, to the URL of its layer8-plugins.json.
func indexURL(source string) (string, error) {
	if strings.HasPrefix(source, "https://") {
		return source, nil
	}
	m := githubSource.FindStringSubmatch(source)
	if m == nil {
		return "", fmt.Errorf("source %q must be owner/repo[@ref] or an https:// URL", source)
	}
	ref := m[3]
	if ref == "" {
		ref = "HEAD"
	}
	return fmt.Sprintf("https://raw.githubusercontent.com/%s/%s/%s/layer8-plugins.json", m[1], m[2], ref), nil
}

func (s *Service) download(rawURL string) ([]byte, error) {
	req, err := http.NewRequest(http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "layer8")
	resp, err := s.o.Client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: %s", rawURL, resp.Status)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, maxDownload+1))
	if err == nil && len(data) > maxDownload {
		err = fmt.Errorf("%s is larger than 1 MB", rawURL)
	}
	return data, err
}

func (s *Service) fetchIndex(source string) index {
	u, err := indexURL(source)
	if err != nil {
		return index{err: err}
	}
	ix := index{url: u}
	data, err := s.download(u)
	if err == nil {
		err = json.Unmarshal(data, &ix)
	}
	ix.err = err
	return ix
}

// index returns the cached index of source, fetching it on first use.
func (s *Service) index(source string) index {
	s.mu.Lock()
	ix, ok := s.indexes[source]
	s.mu.Unlock()
	if ok {
		return ix
	}
	ix = s.fetchIndex(source)
	s.mu.Lock()
	s.indexes[source] = ix
	s.mu.Unlock()
	return ix
}

func (s *Service) marketplaceFields(st state) map[string]any {
	sources, plugins := []map[string]any{}, []map[string]any{}
	for _, src := range st.Settings.Sources {
		ix := s.index(src)
		sources = append(sources, map[string]any{"source": src, "name": ix.Name, "error": errText(ix.err)})
		for _, p := range ix.Plugins {
			inst, ok := st.Settings.Installed[p.ID]
			if !ok || inst.Source != src {
				inst = Installed{}
			}
			plugins = append(plugins, map[string]any{
				"source": src, "id": p.ID, "name": p.Name, "description": p.Description, "version": p.Version,
				"installed": inst.Source != "", "installedVersion": inst.Version,
			})
		}
	}
	return map[string]any{"sources": sources, "plugins": plugins}
}

func errText(err error) string {
	if err == nil {
		return ""
	}
	return err.Error()
}

func (s *Service) marketplaceActions() []tree.Action {
	when := on("marketplace")
	source := `"source":{"type":"string","description":"owner/repo[@ref] on GitHub, or the https:// URL of a layer8-plugins.json"}`
	id := `"id":{"type":"string","description":"The plugin's id in its source's listing"}`
	return []tree.Action{
		{Name: "add-source", Help: "Add a plugin source after fetching its index once", When: when, Run: s.addSource,
			Args: json.RawMessage(`{"type":"object","required":["source"],"properties":{` + source + `}}`)},
		{Name: "remove-source", Help: "Remove a plugin source; plugins installed from it stay until uninstalled", When: when, Run: s.removeSource,
			Args: json.RawMessage(`{"type":"object","required":["source"],"properties":{` + source + `}}`)},
		{Name: "refresh", Help: "Fetch every source's index again", When: when, Run: s.refresh},
		{Name: "install", Help: "Install or update a plugin from a source into the plugins folder", When: when, Run: s.install,
			Args: json.RawMessage(`{"type":"object","required":["source","id"],"properties":{` + source + `,` + id + `}}`)},
		{Name: "uninstall", Help: "Remove a plugin installed from a source", When: when, Run: s.uninstall,
			Args: json.RawMessage(`{"type":"object","required":["id"],"properties":{` + id + `}}`)},
	}
}

func (s *Service) addSource(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Source string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	src := strings.TrimSpace(a.Source)
	ix := s.fetchIndex(src)
	if ix.err != nil {
		return tree.Result{}, ix.err
	}
	err = s.update(func(st *state) error {
		if slices.Contains(st.Settings.Sources, src) {
			return fmt.Errorf("source %q is already added", src)
		}
		st.Settings.Sources = append(st.Settings.Sources, src)
		s.indexes[src] = ix
		return nil
	})
	return tree.Result{Message: fmt.Sprintf("added %s: %d plugins", src, len(ix.Plugins))}, err
}

func (s *Service) removeSource(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Source string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.update(func(st *state) error {
		i := slices.Index(st.Settings.Sources, a.Source)
		if i < 0 {
			return fmt.Errorf("no source %q", a.Source)
		}
		st.Settings.Sources = slices.Delete(st.Settings.Sources, i, i+1)
		delete(s.indexes, a.Source)
		return nil
	})
	return tree.Result{Message: "removed " + a.Source}, err
}

func (s *Service) refresh(context.Context, tree.Node, json.RawMessage, tree.Actor) (tree.Result, error) {
	st, err := s.load()
	if err != nil {
		return tree.Result{}, err
	}
	s.mu.Lock()
	clear(s.indexes)
	s.mu.Unlock()
	var errs []error
	for _, src := range st.Settings.Sources {
		if ix := s.index(src); ix.err != nil {
			errs = append(errs, ix.err)
		}
	}
	return tree.Result{Message: fmt.Sprintf("refreshed %d sources", len(st.Settings.Sources))}, errors.Join(errs...)
}

func (s *Service) install(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ Source, ID string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	ix := s.index(a.Source)
	if ix.err != nil {
		return tree.Result{}, ix.err
	}
	i := slices.IndexFunc(ix.Plugins, func(p listing) bool { return p.ID == a.ID })
	if i < 0 {
		return tree.Result{}, fmt.Errorf("source %s lists no plugin with id %q", a.Source, a.ID)
	}
	p := ix.Plugins[i]
	if !listedID.MatchString(p.ID) {
		return tree.Result{}, fmt.Errorf("plugin id %q must be a lowercase UUID", p.ID)
	}
	if !listedName.MatchString(p.Name) {
		return tree.Result{}, fmt.Errorf("plugin name %q must be lowercase letters, digits and -", p.Name)
	}
	if err := p.Connection.validate(); err != nil {
		return tree.Result{}, fmt.Errorf("plugin %s: %w", p.Name, err)
	}
	file, err := resolveFile(ix.url, p.File)
	if err != nil {
		return tree.Result{}, err
	}
	data, err := s.download(file)
	if err != nil {
		return tree.Result{}, err
	}
	path := s.path("plugins", p.ID+".js")
	err = s.updateInstalled(func(installed map[string]Installed) error {
		if inst, ok := installed[p.ID]; ok && inst.Source != a.Source {
			return fmt.Errorf("plugin %s is already installed from %s", p.ID, inst.Source)
		} else if _, err := os.Stat(path); !ok && err == nil {
			return fmt.Errorf("a plugin file %s.js that no source installed is already in the plugins folder", p.ID)
		}
		if legacy, ok := installed[p.Name]; ok && legacy.Source == a.Source {
			if err := s.removePluginFile(p.Name); err != nil {
				return err
			}
			delete(installed, p.Name)
		}
		if err := writeFile(path, data); err != nil {
			return err
		}
		installed[p.ID] = Installed{Source: a.Source, Version: p.Version, Name: p.Name, Connection: p.Connection}
		return nil
	})
	return tree.Result{Message: fmt.Sprintf("installed %s %s", p.Name, p.Version)}, err
}

func resolveFile(indexURL, file string) (string, error) {
	base, err := url.Parse(indexURL)
	if err != nil {
		return "", err
	}
	ref, err := url.Parse(file)
	if err != nil {
		return "", err
	}
	u := base.ResolveReference(ref)
	if u.Scheme != "https" {
		return "", fmt.Errorf("plugin file %q must be served over https", file)
	}
	return u.String(), nil
}

func (s *Service) uninstall(_ context.Context, _ tree.Node, args json.RawMessage, _ tree.Actor) (tree.Result, error) {
	a, err := decode[struct{ ID string }](args)
	if err != nil {
		return tree.Result{}, err
	}
	err = s.updateInstalled(func(installed map[string]Installed) error {
		if _, ok := installed[a.ID]; !ok {
			return fmt.Errorf("no plugin %q was installed from a source", a.ID)
		}
		if err := s.removePluginFile(a.ID); err != nil {
			return err
		}
		delete(installed, a.ID)
		return nil
	})
	return tree.Result{Message: "uninstalled " + a.ID}, err
}

func (s *Service) removePluginFile(stem string) error {
	if err := os.Remove(s.path("plugins", stem+".js")); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	return nil
}

func (s *Service) updateInstalled(change func(map[string]Installed) error) error {
	var after map[string]Installed
	err := s.update(func(st *state) error {
		if st.Settings.Installed == nil {
			st.Settings.Installed = map[string]Installed{}
		}
		if err := change(st.Settings.Installed); err != nil {
			return err
		}
		after = maps.Clone(st.Settings.Installed)
		return nil
	})
	if err == nil && s.o.Installed != nil {
		s.o.Installed(after)
	}
	return err
}

// InstalledPlugins returns the plugins installed from sources, keyed by id.
func (s *Service) InstalledPlugins() (map[string]Installed, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	st, err := s.load()
	return st.Settings.Installed, err
}

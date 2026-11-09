/*
 * swarm-control.exe: the Windows counterpart of native/SwarmControl.swift.
 *
 * It speaks the same protocol: one JSON request per stdin line, one JSON
 * response per stdout line ({"requestId":n,"result":...} or {"requestId":n,
 * "error":"..."}). src/main/native-control.ts drives it unchanged.
 *
 * Capture stays in Electron (desktopCapturer). This helper only lists windows
 * and delivers input. Pointer, scroll, plain keys and text are posted to the
 * target window's thread, so the app does not have to come to the front. Key
 * chords with Ctrl/Alt/Cmd cannot be posted (apps read modifier state from the
 * real keyboard), so those switch to the app, send real input, and switch back.
 *
 * Build (any OS with mingw-w64): node scripts/build-native-win.mjs
 */
#define WIN32_LEAN_AND_MEAN
#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <dwmapi.h>
#include <fcntl.h>
#include <io.h>
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <wchar.h>

#ifndef DWMWA_EXTENDED_FRAME_BOUNDS
#define DWMWA_EXTENDED_FRAME_BOUNDS 9
#endif
#ifndef DWMWA_CLOAKED
#define DWMWA_CLOAKED 14
#endif

/* ---------- output buffer ---------- */
typedef struct { char *data; size_t len, cap; } Buf;
static void put(Buf *b, const char *s, size_t n) {
  if (b->len + n + 1 > b->cap) { b->cap = (b->len + n + 1) * 2; b->data = realloc(b->data, b->cap); }
  memcpy(b->data + b->len, s, n); b->len += n; b->data[b->len] = 0;
}
static void puts_(Buf *b, const char *s) { put(b, s, strlen(s)); }
static void putf(Buf *b, const char *fmt, ...) {
  char tmp[256]; va_list args; va_start(args, fmt); int n = vsnprintf(tmp, sizeof tmp, fmt, args); va_end(args);
  if (n > 0) put(b, tmp, (size_t)(n < (int)sizeof tmp ? n : (int)sizeof tmp - 1));
}
static void put_wstr(Buf *b, const wchar_t *w) {
  puts_(b, "\"");
  for (; *w; w++) {
    wchar_t c = *w;
    if (c == L'"') puts_(b, "\\\""); else if (c == L'\\') puts_(b, "\\\\");
    else if (c < 0x20 || c >= 0x7f) putf(b, "\\u%04x", (unsigned)c);
    else { char ch = (char)c; put(b, &ch, 1); }
  }
  puts_(b, "\"");
}
static void put_astr(Buf *b, const char *s) {
  puts_(b, "\"");
  for (; *s; s++) {
    if (*s == '"') puts_(b, "\\\""); else if (*s == '\\') puts_(b, "\\\\");
    else if ((unsigned char)*s < 0x20) putf(b, "\\u%04x", (unsigned)(unsigned char)*s);
    else put(b, s, 1);
  }
  puts_(b, "\"");
}

/* ---------- minimal JSON reader for flat request objects ---------- */
static const char *ws(const char *p) { while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++; return p; }
static const char *skip_string(const char *p) { /* p at opening quote */
  for (p++; *p && *p != '"'; p++) if (*p == '\\' && p[1]) p++;
  return *p ? p + 1 : p;
}
static const char *skip_value(const char *p) {
  p = ws(p);
  if (*p == '"') return skip_string(p);
  if (*p == '[' || *p == '{') {
    char open = *p, close = open == '[' ? ']' : '}'; int depth = 0;
    for (; *p; p++) {
      if (*p == '"') { p = skip_string(p) - 1; continue; }
      if (*p == open) depth++;
      else if (*p == close && --depth == 0) return p + 1;
    }
    return p;
  }
  while (*p && *p != ',' && *p != '}' && *p != ']') p++;
  return p;
}
/* Value of a top-level key, or NULL. */
static const char *field(const char *json, const char *key) {
  const char *p = ws(json);
  if (*p != '{') return NULL;
  p++;
  size_t keylen = strlen(key);
  for (;;) {
    p = ws(p);
    if (*p != '"') return NULL;
    const char *k = p + 1, *end = skip_string(p);
    int match = (size_t)(end - 1 - k) == keylen && strncmp(k, key, keylen) == 0;
    p = ws(end);
    if (*p != ':') return NULL;
    p = ws(p + 1);
    if (match) return p;
    p = ws(skip_value(p));
    if (*p != ',') return NULL;
    p++;
  }
}
static int num(const char *json, const char *key, double *out) {
  const char *v = field(json, key);
  if (!v || !(*v == '-' || (*v >= '0' && *v <= '9'))) return 0;
  *out = strtod(v, NULL); return 1;
}
static double numor(const char *json, const char *key, double fallback) { double v; return num(json, key, &v) ? v : fallback; }
/* Decodes a JSON string (at p) into UTF-16. Returns length, or -1. */
static int decode_wstr(const char *p, wchar_t *out, int cap) {
  if (!p || *p != '"') return -1;
  int n = 0; p++;
  while (*p && *p != '"' && n < cap - 1) {
    unsigned c = (unsigned char)*p;
    if (c == '\\') {
      p++;
      switch (*p) {
        case 'n': out[n++] = L'\n'; break; case 'r': out[n++] = L'\r'; break; case 't': out[n++] = L'\t'; break;
        case 'b': out[n++] = 8; break; case 'f': out[n++] = 12; break;
        case 'u': { char hex[5] = {0}; for (int i = 0; i < 4 && p[1]; i++) hex[i] = *++p; out[n++] = (wchar_t)strtoul(hex, NULL, 16); break; }
        default: out[n++] = (wchar_t)(unsigned char)*p; break;
      }
      p++;
    } else if (c < 0x80) { out[n++] = (wchar_t)c; p++; }
    else { /* UTF-8 sequence */
      int extra = c >= 0xf0 ? 3 : c >= 0xe0 ? 2 : 1;
      unsigned cp = c & (0x3f >> extra);
      for (int i = 0; i < extra && p[1]; i++) cp = (cp << 6) | ((unsigned char)*++p & 0x3f);
      p++;
      if (cp >= 0x10000 && n < cap - 2) { cp -= 0x10000; out[n++] = (wchar_t)(0xd800 + (cp >> 10)); out[n++] = (wchar_t)(0xdc00 + (cp & 0x3ff)); }
      else out[n++] = (wchar_t)cp;
    }
  }
  out[n] = 0;
  return n;
}
static int str(const char *json, const char *key, char *out, int cap) { /* ASCII-only fields */
  wchar_t w[64]; int n = decode_wstr(field(json, key), w, 64);
  if (n < 0) { out[0] = 0; return 0; }
  int i = 0; for (; i < n && i < cap - 1; i++) out[i] = (char)(w[i] < 128 ? w[i] : '?');
  out[i] = 0; return 1;
}
static int has_modifier(const char *json, const char *name) {
  const char *v = field(json, "modifiers");
  if (!v || *v != '[') return 0;
  const char *end = skip_value(v);
  char quoted[16]; snprintf(quoted, sizeof quoted, "\"%s\"", name);
  const char *hit = strstr(v, quoted);
  return hit && hit < end;
}
static int int_array(const char *json, const char *key, int *out, int cap) {
  const char *v = field(json, key);
  if (!v || *v != '[') return -1;
  int n = 0; v++;
  for (;;) {
    v = ws(v);
    if (*v == ']') return n;
    if (n >= cap || !(*v == '-' || (*v >= '0' && *v <= '9'))) return -1;
    out[n++] = (int)strtol(v, (char **)&v, 10);
    v = ws(v);
    if (*v == ',') v++;
  }
}

/* ---------- windows ---------- */
static HWND swarm_hwnd(double id) { return (HWND)(intptr_t)(long long)id; }

static int window_pid(HWND hwnd) { DWORD pid = 0; GetWindowThreadProcessId(hwnd, &pid); return (int)pid; }

static RECT bounds_of(HWND hwnd) {
  RECT r;
  if (FAILED(DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &r, sizeof r))) GetWindowRect(hwnd, &r);
  return r;
}

static int listable(HWND hwnd) {
  if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return 0;
  LONG_PTR ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);
  if ((ex & WS_EX_TOOLWINDOW) && !(ex & WS_EX_APPWINDOW)) return 0;
  if (GetWindow(hwnd, GW_OWNER) && !(ex & WS_EX_APPWINDOW)) return 0;
  DWORD cloaked = 0;
  if (SUCCEEDED(DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &cloaked, sizeof cloaked)) && cloaked) return 0;
  RECT r = bounds_of(hwnd);
  return r.right - r.left > 100 && r.bottom - r.top > 80;
}

static void exe_of(int pid, wchar_t *path, DWORD cap, wchar_t *name, int namecap) {
  path[0] = 0; name[0] = 0;
  HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, (DWORD)pid);
  if (process) { DWORD size = cap; if (!QueryFullProcessImageNameW(process, 0, path, &size)) path[0] = 0; CloseHandle(process); }
  const wchar_t *base = wcsrchr(path, L'\\'); base = base ? base + 1 : path;
  wcsncpy(name, *base ? base : L"App", namecap - 1); name[namecap - 1] = 0;
  wchar_t *dot = wcsrchr(name, L'.'); if (dot && _wcsicmp(dot, L".exe") == 0) *dot = 0;
}

static void put_window(Buf *b, HWND hwnd) {
  wchar_t title[512], path[MAX_PATH * 2], name[260];
  GetWindowTextW(hwnd, title, 512);
  int pid = window_pid(hwnd);
  exe_of(pid, path, MAX_PATH * 2, name, 260);
  RECT r = bounds_of(hwnd);
  putf(b, "{\"windowId\":%lld,\"pid\":%d,\"title\":", (long long)(intptr_t)hwnd, pid);
  put_wstr(b, title); puts_(b, ",\"appName\":"); put_wstr(b, name); puts_(b, ",\"appPath\":"); put_wstr(b, path);
  putf(b, ",\"x\":%ld,\"y\":%ld,\"width\":%ld,\"height\":%ld}", r.left, r.top, r.right - r.left, r.bottom - r.top);
}

typedef struct { Buf *b; int count; } ListState;
static BOOL CALLBACK list_one(HWND hwnd, LPARAM data) {
  ListState *state = (ListState *)data;
  if (!listable(hwnd)) return TRUE;
  if (state->count++) puts_(state->b, ",");
  put_window(state->b, hwnd);
  return TRUE;
}

/* ---------- input ---------- */
static HWND deepest_child(HWND top, POINT screen) {
  HWND h = top;
  for (int depth = 0; depth < 32; depth++) {
    POINT c = screen; ScreenToClient(h, &c);
    HWND child = ChildWindowFromPointEx(h, c, CWP_SKIPINVISIBLE | CWP_SKIPDISABLED | CWP_SKIPTRANSPARENT);
    if (!child || child == h) break;
    h = child;
  }
  return h;
}

static HWND focus_target(HWND top) {
  GUITHREADINFO info; ZeroMemory(&info, sizeof info); info.cbSize = sizeof info;
  DWORD thread = GetWindowThreadProcessId(top, NULL);
  if (GetGUIThreadInfo(thread, &info) && info.hwndFocus && (info.hwndFocus == top || IsChild(top, info.hwndFocus))) return info.hwndFocus;
  return top;
}

static int post(HWND hwnd, UINT message, WPARAM w, LPARAM l, const char **error) {
  if (PostMessageW(hwnd, message, w, l)) return 1;
  *error = GetLastError() == ERROR_ACCESS_DENIED ? "This app runs as administrator, so Windows blocks input from Swarm. Run Swarm as administrator or the app without it." : "This window stopped accepting input. Choose it again.";
  return 0;
}

static WORD vk_for(const char *key) {
  static const struct { const char *name; WORD vk; } named[] = {
    {"Enter", VK_RETURN}, {"Tab", VK_TAB}, {"Space", VK_SPACE}, {"Backspace", VK_BACK}, {"Escape", VK_ESCAPE},
    {"ArrowLeft", VK_LEFT}, {"ArrowRight", VK_RIGHT}, {"ArrowDown", VK_DOWN}, {"ArrowUp", VK_UP}, {"Delete", VK_DELETE},
    {"Home", VK_HOME}, {"End", VK_END}, {"PageUp", VK_PRIOR}, {"PageDown", VK_NEXT}, {" ", VK_SPACE},
  };
  for (size_t i = 0; i < sizeof named / sizeof *named; i++) if (strcmp(key, named[i].name) == 0) return named[i].vk;
  if (strlen(key) == 1) {
    char c = key[0];
    if (c >= 'a' && c <= 'z') return (WORD)(c - 'a' + 'A');
    if ((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9')) return (WORD)c;
    SHORT scan = VkKeyScanW((WCHAR)(unsigned char)c);
    if (scan != -1) return (WORD)(scan & 0xff);
  }
  return 0;
}

static LPARAM key_lparam(WORD vk, int up) {
  UINT scan = MapVirtualKeyW(vk, MAPVK_VK_TO_VSC);
  LPARAM l = 1 | ((LPARAM)scan << 16);
  if (vk == VK_LEFT || vk == VK_RIGHT || vk == VK_UP || vk == VK_DOWN || vk == VK_DELETE || vk == VK_HOME || vk == VK_END || vk == VK_PRIOR || vk == VK_NEXT) l |= 1 << 24;
  if (up) l |= (LPARAM)3 << 30;
  return l;
}

static int bring_forward(HWND top) {
  if (GetForegroundWindow() == top) return 1;
  /* A tap on a modifier makes this process the last input source, which
     Windows requires before it lets a background process switch apps. */
  INPUT tap[2] = {0};
  tap[0].type = tap[1].type = INPUT_KEYBOARD; tap[0].ki.wVk = tap[1].ki.wVk = VK_MENU; tap[1].ki.dwFlags = KEYEVENTF_KEYUP;
  SendInput(2, tap, sizeof *tap);
  SetForegroundWindow(top);
  for (int i = 0; i < 50 && GetForegroundWindow() != top; i++) Sleep(10);
  return GetForegroundWindow() == top;
}

static const char *send_chord(HWND top, WORD vk, const char *json) {
  WORD mods[3]; int count = 0;
  if (has_modifier(json, "meta") || has_modifier(json, "ctrl")) mods[count++] = VK_CONTROL;
  if (has_modifier(json, "alt")) mods[count++] = VK_MENU;
  if (has_modifier(json, "shift")) mods[count++] = VK_SHIFT;
  HWND back = GetForegroundWindow();
  if (!bring_forward(top)) return "Windows did not let Swarm switch to this app for the shortcut. Click its pane and try again.";
  INPUT in[8] = {0}; int n = 0;
  for (int i = 0; i < count; i++) { in[n].type = INPUT_KEYBOARD; in[n++].ki.wVk = mods[i]; }
  in[n].type = INPUT_KEYBOARD; in[n++].ki.wVk = vk;
  in[n].type = INPUT_KEYBOARD; in[n].ki.wVk = vk; in[n++].ki.dwFlags = KEYEVENTF_KEYUP;
  for (int i = count - 1; i >= 0; i--) { in[n].type = INPUT_KEYBOARD; in[n].ki.wVk = mods[i]; in[n++].ki.dwFlags = KEYEVENTF_KEYUP; }
  SendInput((UINT)n, in, sizeof *in);
  Sleep(40);
  if (back && back != top && GetForegroundWindow() == top) bring_forward(back);
  return NULL;
}

static struct { HWND window; int button; DWORD time; POINT at; } last_down;
static int held_buttons;

static const char *pointer(HWND top, const char *json, RECT r) {
  POINT screen = { r.left + (LONG)lround(numor(json, "x", 0) * (r.right - r.left)), r.top + (LONG)lround(numor(json, "y", 0) * (r.bottom - r.top)) };
  HWND target = deepest_child(top, screen);
  POINT client = screen; ScreenToClient(target, &client);
  LPARAM l = MAKELPARAM((short)client.x, (short)client.y);
  char phase[8]; str(json, "phase", phase, sizeof phase);
  int button = (int)numor(json, "button", phase[0] == 'm' ? -1 : 0);
  static const WPARAM masks[3] = { MK_LBUTTON, MK_MBUTTON, MK_RBUTTON };
  if (strcmp(phase, "down") == 0 && button >= 0 && button <= 2) held_buttons |= (int)masks[button];
  WPARAM w = (WPARAM)held_buttons;
  if (has_modifier(json, "ctrl") || has_modifier(json, "meta")) w |= MK_CONTROL;
  if (has_modifier(json, "shift")) w |= MK_SHIFT;
  const char *error = NULL;
  if (strcmp(phase, "move") == 0) { post(target, WM_MOUSEMOVE, w, l, &error); return error; }
  if (button < 0 || button > 2) return "Invalid mouse button";
  static const UINT downs[3] = { WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_RBUTTONDOWN }, ups[3] = { WM_LBUTTONUP, WM_MBUTTONUP, WM_RBUTTONUP }, doubles[3] = { WM_LBUTTONDBLCLK, WM_MBUTTONDBLCLK, WM_RBUTTONDBLCLK };
  if (strcmp(phase, "down") == 0) {
    DWORD now = GetTickCount();
    int twice = last_down.window == target && last_down.button == button && now - last_down.time <= GetDoubleClickTime()
      && abs(screen.x - last_down.at.x) <= GetSystemMetrics(SM_CXDOUBLECLK) / 2 && abs(screen.y - last_down.at.y) <= GetSystemMetrics(SM_CYDOUBLECLK) / 2
      && (GetClassLongPtrW(target, GCL_STYLE) & CS_DBLCLKS);
    last_down.window = twice ? NULL : target; last_down.button = button; last_down.time = now; last_down.at = screen;
    post(target, twice ? doubles[button] : downs[button], w, l, &error);
    return error;
  }
  held_buttons &= ~(int)masks[button];
  post(target, ups[button], w & ~masks[button], l, &error);
  return error;
}

static const char *scroll(HWND top, const char *json, RECT r) {
  POINT screen = { r.left + (LONG)lround(numor(json, "x", 0.5) * (r.right - r.left)), r.top + (LONG)lround(numor(json, "y", 0.5) * (r.bottom - r.top)) };
  HWND target = deepest_child(top, screen);
  LPARAM l = MAKELPARAM((short)screen.x, (short)screen.y); /* wheel messages carry screen coordinates */
  const char *error = NULL;
  /* Browser deltas are ~100 per notch; Windows uses 120. */
  int dy = (int)lround(-numor(json, "deltaY", 0) * 1.2), dx = (int)lround(numor(json, "deltaX", 0) * 1.2);
  if (dy) post(target, WM_MOUSEWHEEL, MAKEWPARAM(held_buttons, (short)dy), l, &error);
  if (dx && !error) post(target, WM_MOUSEHWHEEL, MAKEWPARAM(held_buttons, (short)dx), l, &error);
  return error;
}

static const char *key(HWND top, const char *json) {
  char name[32]; str(json, "key", name, sizeof name);
  WORD vk = vk_for(name);
  if (!vk) return "Unsupported shortcut key";
  if (has_modifier(json, "meta") || has_modifier(json, "ctrl") || has_modifier(json, "alt")) return send_chord(top, vk, json);
  HWND target = focus_target(top);
  const char *error = NULL;
  /* The app's own TranslateMessage turns this into WM_CHAR where the key types. */
  if (post(target, WM_KEYDOWN, vk, key_lparam(vk, 0), &error)) post(target, WM_KEYUP, vk, key_lparam(vk, 1), &error);
  return error;
}

static const char *text(HWND top, const char *json) {
  static wchar_t buffer[16384];
  int n = decode_wstr(field(json, "text"), buffer, 16384);
  HWND target = focus_target(top);
  const char *error = NULL;
  for (int i = 0; i < n && !error; i++) post(target, WM_CHAR, buffer[i] == L'\n' ? L'\r' : buffer[i], 1, &error);
  return error;
}

/* ---------- menus (classic Win32 menu bars) ---------- */
static void menu_label(HMENU menu, int index, wchar_t *out, int cap) {
  wchar_t raw[256]; raw[0] = 0;
  GetMenuStringW(menu, (UINT)index, raw, 256, MF_BYPOSITION);
  int n = 0;
  /* Drop mnemonic markers ("&File"), keep "&&" as "&", and stop at the shortcut column. */
  for (wchar_t *p = raw; *p && *p != L'\t' && n < cap - 1; p++) {
    if (*p == L'&') { if (p[1] != L'&') continue; p++; }
    out[n++] = *p;
  }
  out[n] = 0;
}

static void put_menu(Buf *b, HMENU menu, int *path, int depth, const wchar_t *labels, int *count, int *budget) {
  int items = GetMenuItemCount(menu);
  for (int i = 0; i < items && *budget > 0 && depth < 12; i++) {
    (*budget)--;
    UINT state = GetMenuState(menu, (UINT)i, MF_BYPOSITION);
    if (state & MF_SEPARATOR) continue;
    wchar_t title[256]; menu_label(menu, i, title, 256);
    if (!title[0]) continue;
    wchar_t names[1024]; swprintf(names, 1024, labels[0] ? L"%ls › %ls" : L"%ls%ls", labels, title);
    path[depth] = i;
    HMENU sub = GetSubMenu(menu, i);
    if (sub) { put_menu(b, sub, path, depth + 1, names, count, budget); continue; }
    if ((*count)++) puts_(b, ",");
    puts_(b, "{\"path\":[");
    for (int d = 0; d <= depth; d++) putf(b, d ? ",%d" : "%d", path[d]);
    puts_(b, "],\"label\":"); put_wstr(b, names); puts_(b, ",\"title\":"); put_wstr(b, title);
    putf(b, ",\"enabled\":%s}", state & (MF_DISABLED | MF_GRAYED) ? "false" : "true");
  }
}

static const char *menu_command(HWND top, const char *json) {
  int path[12]; int depth = int_array(json, "path", path, 12);
  if (depth < 1) return "Invalid menu command.";
  HMENU menu = GetMenu(top);
  for (int i = 0; menu && i < depth - 1; i++) menu = GetSubMenu(menu, path[i]);
  if (!menu || path[depth - 1] >= GetMenuItemCount(menu)) return "The app menu changed. Reopen App menu.";
  wchar_t title[256], expected[256]; menu_label(menu, path[depth - 1], title, 256);
  decode_wstr(field(json, "text"), expected, 256);
  UINT state = GetMenuState(menu, (UINT)path[depth - 1], MF_BYPOSITION);
  if (wcscmp(title, expected) != 0 || (state & (MF_DISABLED | MF_GRAYED))) return "This menu command is unavailable. Reopen App menu.";
  const char *error = NULL;
  post(top, WM_COMMAND, MAKEWPARAM(GetMenuItemID(menu, path[depth - 1]), 0), 0, &error);
  return error;
}

/* ---------- request dispatch ---------- */
static void respond(long long id, Buf *result, const char *error) {
  Buf out = {0};
  putf(&out, "{\"requestId\":%lld,", id);
  if (error) { puts_(&out, "\"error\":"); put_astr(&out, error); } else { puts_(&out, "\"result\":"); puts_(&out, result && result->len ? result->data : "{\"ok\":true}"); }
  puts_(&out, "}\n");
  fwrite(out.data, 1, out.len, stdout); fflush(stdout);
  free(out.data);
}

static const char *handle(const char *json, Buf *result) {
  char mode[16]; str(json, "mode", mode, sizeof mode);
  if (strcmp(mode, "permissions") == 0) { puts_(result, "{\"accessibility\":true}"); return NULL; }
  if (strcmp(mode, "icon") == 0) { puts_(result, "\"\""); return NULL; }
  if (strcmp(mode, "windows") == 0) {
    ListState state = { result, 0 };
    puts_(result, "["); EnumWindows(list_one, (LPARAM)&state); puts_(result, "]");
    return NULL;
  }
  double id;
  if (!num(json, "windowId", &id)) return "This window has closed. Choose another window.";
  HWND top = swarm_hwnd(id);
  if (!IsWindow(top) || GetAncestor(top, GA_ROOT) != top) return "This window has closed. Choose another window.";
  double expected;
  if (num(json, "expectedPid", &expected) && (int)expected != window_pid(top)) return "This window belongs to a different app. Choose it again before controlling it.";
  if (IsIconic(top)) return "This window is minimized. Restore it to control it.";
  RECT r = bounds_of(top);
  if (strcmp(mode, "menu") == 0) {
    HMENU menu = GetMenu(top);
    int path[12], count = 0, budget = 2000;
    puts_(result, "[");
    if (menu) put_menu(result, menu, path, 0, L"", &count, &budget);
    puts_(result, "]");
    return NULL;
  }
  if (strcmp(mode, "caret") == 0) {
    GUITHREADINFO info; ZeroMemory(&info, sizeof info); info.cbSize = sizeof info;
    if (!GetGUIThreadInfo(GetWindowThreadProcessId(top, NULL), &info) || !info.hwndCaret) return "The focused document does not report a text caret.";
    POINT at = { info.rcCaret.left, info.rcCaret.top }; ClientToScreen(info.hwndCaret, &at);
    putf(result, "{\"x\":%ld,\"y\":%ld,\"width\":%ld,\"height\":%ld,\"length\":0}", at.x, at.y, info.rcCaret.right - info.rcCaret.left, info.rcCaret.bottom - info.rcCaret.top);
    return NULL;
  }
  if (strcmp(mode, "resize") == 0) {
    double width = numor(json, "width", 0), height = numor(json, "height", 0);
    if (width < 128 || width > 8192 || height < 128 || height > 8192) return "This app does not expose a resizable window.";
    /* Pane sizes arrive in CSS pixels; this process works in physical ones. */
    HMODULE user32 = GetModuleHandleW(L"user32.dll");
    UINT (WINAPI *dpi_for)(HWND) = (UINT (WINAPI *)(HWND))(void *)GetProcAddress(user32, "GetDpiForWindow");
    double scale = dpi_for ? dpi_for(top) / 96.0 : 1.0;
    if (IsZoomed(top)) ShowWindow(top, SW_RESTORE);
    RECT outer, frame = bounds_of(top); GetWindowRect(top, &outer);
    /* SetWindowPos sizes the outer rect, which includes invisible resize borders. */
    int extraW = (outer.right - outer.left) - (frame.right - frame.left), extraH = (outer.bottom - outer.top) - (frame.bottom - frame.top);
    if (!SetWindowPos(top, NULL, 0, 0, (int)lround(width * scale) + extraW, (int)lround(height * scale) + extraH, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE))
      return "This app does not allow its window to be resized.";
    return NULL;
  }
  if (strcmp(mode, "input") != 0) return "Unknown request.";
  char kind[16]; str(json, "kind", kind, sizeof kind);
  const char *error =
    strcmp(kind, "pointer") == 0 ? pointer(top, json, r) :
    strcmp(kind, "scroll") == 0 ? scroll(top, json, r) :
    strcmp(kind, "key") == 0 ? key(top, json) :
    strcmp(kind, "text") == 0 ? text(top, json) :
    strcmp(kind, "menu") == 0 ? menu_command(top, json) : "Unknown input.";
  return error;
}

int main(void) {
  /* Physical pixels everywhere, so window bounds match what desktopCapturer sees. */
  HMODULE user32 = GetModuleHandleW(L"user32.dll");
  BOOL (WINAPI *set_context)(HANDLE) = (BOOL (WINAPI *)(HANDLE))(void *)GetProcAddress(user32, "SetProcessDpiAwarenessContext");
  if (!set_context || !set_context((HANDLE)-4 /* PER_MONITOR_AWARE_V2 */)) SetProcessDPIAware();
  _setmode(_fileno(stdin), _O_BINARY); _setmode(_fileno(stdout), _O_BINARY);
  size_t cap = 1 << 16; char *line = malloc(cap);
  for (;;) {
    size_t len = 0; int c;
    while ((c = getchar()) != EOF && c != '\n') { if (len + 2 > cap) { cap *= 2; line = realloc(line, cap); } line[len++] = (char)c; }
    if (c == EOF && len == 0) break;
    line[len] = 0;
    if (!len) continue;
    double id = numor(line, "requestId", 0);
    Buf result = {0};
    const char *error = handle(line, &result);
    respond((long long)id, &result, error);
    free(result.data);
  }
  return 0;
}

/* A known Win32 target for swarm-control.exe: logs what it receives to
   receiver.log so tests/native-win/run.mjs can check delivery and mapping. */
#include <windows.h>
#include <stdio.h>
static FILE *out; static HWND edit;
static void note(const char *fmt, ...) { va_list a; va_start(a, fmt); vfprintf(out, fmt, a); va_end(a); fputc('\n', out); fflush(out); }
static LRESULT CALLBACK proc(HWND h, UINT m, WPARAM w, LPARAM l) {
  switch (m) {
    case WM_LBUTTONDOWN: note("down %d %d", (short)LOWORD(l), (short)HIWORD(l)); break;
    case WM_LBUTTONUP: note("up %d %d", (short)LOWORD(l), (short)HIWORD(l)); break;
    case WM_RBUTTONDOWN: note("rdown %d %d", (short)LOWORD(l), (short)HIWORD(l)); break;
    case WM_MOUSEWHEEL: note("wheel %d", (short)HIWORD(w)); break;
    case WM_COMMAND:
      if (LOWORD(w) == 101) note("menu hello");
      if ((HWND)l == edit && HIWORD(w) == EN_CHANGE) { char text[512]; GetWindowTextA(edit, text, 512); note("text %s", text); }
      break;
    case WM_DESTROY: PostQuitMessage(0); break;
  }
  return DefWindowProcA(h, m, w, l);
}
int main(void) {
  out = fopen("receiver.log", "w");
  WNDCLASSA c = {0}; c.lpfnWndProc = proc; c.hInstance = GetModuleHandleA(NULL); c.lpszClassName = "SwarmReceiver"; c.hCursor = LoadCursor(NULL, IDC_ARROW); c.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
  RegisterClassA(&c);
  HMENU bar = CreateMenu(), file = CreatePopupMenu();
  AppendMenuA(file, MF_STRING, 101, "Say &Hello\tCtrl+H"); AppendMenuA(file, MF_SEPARATOR, 0, NULL); AppendMenuA(file, MF_STRING | MF_GRAYED, 102, "Disabled");
  AppendMenuA(bar, MF_POPUP, (UINT_PTR)file, "&File");
  HWND w = CreateWindowA("SwarmReceiver", "Swarm Receiver", WS_OVERLAPPEDWINDOW | WS_VISIBLE, 100, 100, 640, 480, NULL, bar, c.hInstance, NULL);
  edit = CreateWindowA("EDIT", "", WS_CHILD | WS_VISIBLE | WS_BORDER | ES_MULTILINE | ES_AUTOVSCROLL, 320, 10, 280, 150, w, NULL, c.hInstance, NULL);
  SetFocus(edit);
  note("ready");
  ACCEL accel = { FCONTROL | FVIRTKEY, 'H', 101 };
  HACCEL table = CreateAcceleratorTableA(&accel, 1);
  MSG msg; while (GetMessageA(&msg, NULL, 0, 0) > 0) { if (!TranslateAcceleratorA(w, table, &msg)) { TranslateMessage(&msg); DispatchMessageA(&msg); } }
  return 0;
}

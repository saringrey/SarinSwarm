// Loaded into the main process on macOS. Keeps the pointer out of mirrored windows.
//
// Chromium asks ScreenCaptureKit to draw the pointer into every capture, and offers no way to
// turn that off. A mirrored window sits behind Swarm, so the pointer drawn into its picture is a
// second pointer under the real one: smaller or larger when the picture is scaled, and trailing
// whenever it moves. The real pointer is already on screen; the picture needs none.
//
// This is a Node-API module with no headers and no functions: loading it is the whole effect.
#import <Foundation/Foundation.h>
#import <objc/runtime.h>
#import <dlfcn.h>

typedef struct napi_env__ *napi_env;
typedef struct napi_value__ *napi_value;

static void (*showsCursor)(id, SEL, BOOL);
static void neverShowsCursor(id self, SEL _cmd, BOOL shows) { showsCursor(self, _cmd, NO); }

__attribute__((visibility("default")))
napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  static dispatch_once_t once;
  dispatch_once(&once, ^{
    dlopen("/System/Library/Frameworks/ScreenCaptureKit.framework/ScreenCaptureKit", RTLD_LAZY);
    Method setter = class_getInstanceMethod(NSClassFromString(@"SCStreamConfiguration"), NSSelectorFromString(@"setShowsCursor:"));
    if (setter) showsCursor = (void (*)(id, SEL, BOOL))method_setImplementation(setter, (IMP)neverShowsCursor);
  });
  return exports;
}

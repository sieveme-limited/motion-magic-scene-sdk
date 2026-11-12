// Compiles one scene's Metal as Motion Magic Desktop does (MetalRenderer: makeLibrary(source:options: nil), then
// makeFunction(name: "main0")), for mm-scene check (lib/metal.mjs > compileMetal). The source comes on stdin.
// Prints "ok" (exit 0), the compiler's message (exit 3), or why it couldn't try (no Metal device: exit 4).
import Foundation
import Metal

let source = String(decoding: FileHandle.standardInput.readDataToEndOfFile(), as: UTF8.self)
guard let device = MTLCreateSystemDefaultDevice() else {
    print("no Metal device")
    exit(4)
}
do {
    let library = try device.makeLibrary(source: source, options: nil)
    guard library.makeFunction(name: "main0") != nil else {
        print("the Metal has no main0, the function the app draws with")
        exit(3)
    }
    print("ok")
} catch {
    print(error.localizedDescription)
    exit(3)
}

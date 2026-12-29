// Peegify for Mac. The page in src/ui is the same one as on Windows; this folder is everything around it.
import AppKit

let app = NSApplication.shared
let peegify = App()
app.delegate = peegify
app.setActivationPolicy(.regular)
app.run()

import SwiftUI
import Capacitor

// SwiftUI's preferredColorScheme would also take the status bar's style away from Capacitor
struct CapacitorView: UIViewControllerRepresentable {
    let interfaceStyle: UIUserInterfaceStyle

    func makeUIViewController(context: Context) -> ThemedBridgeViewController {
        ThemedBridgeViewController()
    }

    func updateUIViewController(_ vc: ThemedBridgeViewController, context: Context) {
        vc.windowStyle = interfaceStyle
    }
}

final class ThemedBridgeViewController: CAPBridgeViewController {
    var windowStyle: UIUserInterfaceStyle = .unspecified {
        didSet { viewIfLoaded?.window?.overrideUserInterfaceStyle = windowStyle }
    }

    // The window is there from now on, before anything is drawn
    override func viewIsAppearing(_ animated: Bool) {
        super.viewIsAppearing(animated)
        view.window?.overrideUserInterfaceStyle = windowStyle
    }
}

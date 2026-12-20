import SwiftUI
import WebKit

@main
struct UltimateDriveApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}

struct ContentView: View {
    @AppStorage("server_url") private var savedUrl: String = ""
    @State private var inputUrl: String = ""
    @State private var activeUrl: URL? = nil

    var body: some View {
        ZStack {
            Color(red: 7/255, green: 11/255, blue: 18/255).ignoresSafeArea()
            if let url = activeUrl {
                VStack(spacing: 0) {
                    WebView(url: url)
                        .ignoresSafeArea(edges: .bottom)
                }
            } else {
                VStack(spacing: 16) {
                    Text("Ultimate Drive")
                        .font(.title.bold())
                        .foregroundColor(.white)
                    Text("Enter your Ultimate Drive server URL\n(Options > Remote access)")
                        .font(.subheadline)
                        .foregroundColor(.gray)
                        .multilineTextAlignment(.center)
                    TextField("http://192.168.1.100:8090", text: $inputUrl)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.URL)
                        .padding()
                        .background(Color(red: 19/255, green: 28/255, blue: 40/255))
                        .foregroundColor(.white)
                        .cornerRadius(10)
                    Button("Connect") {
                        var raw = inputUrl.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !raw.hasPrefix("http://") && !raw.hasPrefix("https://") {
                            raw = "http://" + raw
                        }
                        if URL(string: raw)?.port == nil {
                            raw = raw.trimmingCharacters(in: CharacterSet(charactersIn: "/")) + ":8090"
                        }
                        savedUrl = raw
                        activeUrl = URL(string: raw)
                    }
                    .frame(maxWidth: .infinity)
                    .padding()
                    .background(Color(red: 42/255, green: 171/255, blue: 238/255))
                    .foregroundColor(Color(red: 6/255, green: 19/255, blue: 29/255))
                    .font(.headline)
                    .cornerRadius(10)
                }
                .padding(32)
            }
        }
        .onAppear {
            inputUrl = savedUrl
            if !savedUrl.isEmpty, let u = URL(string: savedUrl) {
                activeUrl = u
            }
        }
    }
}

struct WebView: UIViewRepresentable {
    let url: URL
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 7/255, green: 11/255, blue: 18/255, alpha: 1)
        wv.load(URLRequest(url: url))
        return wv
    }
    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

import SwiftUI

struct ContentView: View {
    @State private var store = WebViewStore()
    @State private var networkMonitor = NetworkMonitor()

    var body: some View {
        ZStack {
            Color.white
                .ignoresSafeArea()

            WebView(store: store)
                .ignoresSafeArea()
                .frame(maxWidth: .infinity, maxHeight: .infinity)

            if showSplash {
                SplashView()
                    .transition(.opacity)
            }

            if !networkMonitor.isConnected {
                ErrorOverlay(
                    title: "网络不可用",
                    message: "请检查 Wi‑Fi 或蜂窝数据连接。",
                    buttonTitle: "重试",
                    action: retryLoad
                )
            } else if store.showLoadError {
                ErrorOverlay(
                    title: "加载失败",
                    message: store.errorMessage,
                    buttonTitle: "重新加载",
                    action: retryLoad
                )
            }
        }
        .overlay(alignment: .top) {
            if store.isLoading && store.hasLoadedOnce {
                ProgressView(value: store.estimatedProgress)
                    .progressViewStyle(.linear)
                    .tint(Color("BrandAccent"))
                    .frame(height: 2)
            }
        }
        .onAppear {
            LocationService.shared.requestPermissionIfNeeded()
        }
    }

    private var showSplash: Bool {
        !store.hasLoadedOnce && store.isLoading
    }

    private func retryLoad() {
        guard networkMonitor.isConnected else { return }
        store.reload()
    }
}

private struct ErrorOverlay: View {
    let title: String
    let message: String
    let buttonTitle: String
    let action: () -> Void

    var body: some View {
        ZStack {
            Color.white
                .ignoresSafeArea()

            VStack(spacing: 16) {
                Image(systemName: "wifi.exclamationmark")
                    .font(.system(size: 44))
                    .foregroundStyle(Color("BrandAccent"))

                Text(title)
                    .font(.title3.weight(.semibold))
                    .foregroundStyle(Color("BrandText"))

                Text(message)
                    .font(.body)
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 32)

                Button(buttonTitle, action: action)
                    .buttonStyle(.borderedProminent)
                    .tint(Color("BrandAccent"))
            }
            .padding(24)
        }
    }
}

#Preview {
    ContentView()
}

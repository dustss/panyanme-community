import SwiftUI

/// 与 App Icon 一致的启动/加载画面，供首屏等待与系统 Launch Screen 复用视觉。
struct SplashContent: View {
    var showsProgress: Bool = true

    var body: some View {
        ZStack {
            Color("LaunchBackground")
                .ignoresSafeArea()

            VStack(spacing: 20) {
                Image("SplashIcon")
                    .resizable()
                    .aspectRatio(1, contentMode: .fit)
                    .frame(width: 120, height: 120)
                    .clipShape(RoundedRectangle(cornerRadius: 26, style: .continuous))
                    .shadow(color: .black.opacity(0.12), radius: 12, y: 6)

                Text("攀岩么")
                    .font(.title2.weight(.semibold))
                    .foregroundStyle(Color("BrandText"))

                if showsProgress {
                    ProgressView()
                        .tint(Color("BrandText"))
                        .padding(.top, 4)
                }
            }
        }
    }
}

struct SplashView: View {
    var body: some View {
        SplashContent(showsProgress: true)
    }
}

#Preview {
    SplashView()
}

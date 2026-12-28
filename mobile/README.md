# 在自己的站点上运行移动客户端

两个客户端用 WebView 承载社区页面，原生层提供网络检测、位置、文件选择等能力。请先部署 HTTPS 站点。源码默认使用示例域名，正式签名与安装包不随代码分发。

## iOS

在 Xcode 中打开 `ios/室内攀岩/室内攀岩.xcodeproj`，选择自己的开发团队与 Bundle Identifier。部署目标为 iOS 17。修改 [AppConfig.swift](ios/室内攀岩/室内攀岩/AppConfig.swift) 内的生产和测试主机名，再运行应用。

## Android

用 Android Studio 打开 [android](android)，安装 SDK 36.1 和 JDK 21。最低系统为 Android 13。编辑 [AppConfig.kt](android/app/src/main/java/climbing/dusts/me/AppConfig.kt)，将两个主机名换成自己的域名。自行发布时还需配置应用 ID、签名与更新地址。

```bash
cd mobile/android
./gradlew :app:assembleDebug
```

调试时检查页面加载、切换网络、照片选择、权限拒绝和恢复。签名材料及 `keystore.properties` 仅保留在自己控制的环境中。

微信端见 [panyanme](https://github.com/dustss/panyanme)。三个客户端共享 Web 端的选点交互与视觉服务。

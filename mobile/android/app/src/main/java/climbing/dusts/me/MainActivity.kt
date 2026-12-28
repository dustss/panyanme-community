package climbing.dusts.me

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.webkit.WebView
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.isVisible
import climbing.dusts.me.databinding.ActivityMainBinding

class MainActivity : AppCompatActivity(), MainActivityHost {

    private lateinit var binding: ActivityMainBinding
    private lateinit var locationInjector: LocationInjector
    private lateinit var fileChooserHandler: FileChooserHandler
    internal var networkMonitor: NetworkMonitor? = null
        private set

    private lateinit var appUpdateChecker: AppUpdateChecker

    private var hasLoadedOnce = false
    private var isLoading = false
    private var isConnected = true
    private var showLoadError = false
    private var errorMessage = ""
    private var hasLoadedInitialUrl = false
    private var refreshOnNextResume = false

    override val activity: MainActivity get() = this

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        ViewCompat.setOnApplyWindowInsetsListener(binding.root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }

        locationInjector = LocationInjector(this)
        fileChooserHandler = FileChooserHandler(this)
        appUpdateChecker = AppUpdateChecker(this)

        setupWebView()
        setupBackPress()
        setupErrorOverlay()
        setupNetworkMonitor()

        locationInjector.requestPermissionIfNeeded(this)

        if (!hasLoadedInitialUrl) {
            hasLoadedInitialUrl = true
            loadHome()
        }

        appUpdateChecker.checkForUpdate()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val webView = binding.webView
        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, false)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            @Suppress("DEPRECATION")
            databaseEnabled = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            loadWithOverviewMode = true
            useWideViewPort = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            mediaPlaybackRequiresUserGesture = false
        }

        val pageBackground = getColor(R.color.page_background)
        webView.setBackgroundColor(pageBackground)

        val webViewClient = ClimbingWebViewClient(this)
        val webChromeClient = ClimbingWebChromeClient(this, fileChooserHandler)
        webView.webViewClient = webViewClient
        webView.webChromeClient = webChromeClient
    }

    private fun setupBackPress() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    val webView = binding.webView
                    if (webView.canGoBack()) {
                        webView.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                    }
                }
            },
        )
    }

    private fun setupErrorOverlay() {
        binding.errorOverlay.errorRetryButton.setOnClickListener {
            retryLoad()
        }
    }

    private fun setupNetworkMonitor() {
        networkMonitor = NetworkMonitor(this) { connected ->
            isConnected = connected
            runOnUiThread { updateOverlays() }
        }
        networkMonitor?.start()
    }

    fun loadHome() {
        binding.webView.loadUrl(AppConfig.baseUrl)
    }

    fun reload() {
        binding.webView.reload()
    }

    private fun retryLoad() {
        if (!isConnected) return
        showLoadError = false
        errorMessage = ""
        updateOverlays()
        reload()
    }

    fun updateLoadProgress(progress: Int) {
        if (!hasLoadedOnce) return
        isLoading = progress < 100
        binding.topProgress.isVisible = progress in 0..99
        binding.topProgress.progress = progress
        if (progress >= 100) {
            binding.topProgress.isVisible = false
        }
    }

    override fun onPageStarted() {
        isLoading = true
        showLoadError = false
        errorMessage = ""
        updateOverlays()
    }

    override fun onResume() {
        super.onResume()
        if (refreshOnNextResume && hasLoadedOnce) {
            refreshOnNextResume = false
            reload()
            appUpdateChecker.checkForUpdate()
        }
    }

    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) {
            refreshOnNextResume = true
        }
    }

    override fun onPageFinished(url: String?) {
        isLoading = false
        hasLoadedOnce = true
        showLoadError = false
        binding.topProgress.isVisible = false
        locationInjector.injectCachedLocation(binding.webView)
        updateOverlays()
    }

    override fun onMainFrameError(errorCode: Int, description: String?) {
        if (hasLoadedOnce) return
        isLoading = false
        showLoadError = true
        errorMessage = if (BuildConfig.DEBUG) {
            "页面加载失败（$errorCode）：${description ?: "未知错误"}"
        } else {
            getString(R.string.error_load_failed)
        }
        updateOverlays()
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == LocationInjector.REQUEST_LOCATION_PERMISSION) {
            if (locationInjector.hasLocationPermission()) {
                locationInjector.injectCachedLocation(binding.webView)
            }
        }
    }

    override fun onDestroy() {
        networkMonitor?.stop()
        binding.webView.apply {
            stopLoading()
            destroy()
        }
        super.onDestroy()
    }

    private fun updateOverlays() {
        val showSplash = !hasLoadedOnce && isLoading && !showLoadError
        binding.splashOverlay.root.isVisible = showSplash

        when {
            !isConnected -> {
                binding.errorOverlay.root.isVisible = true
                binding.errorOverlay.errorTitle.setText(R.string.error_network_title)
                binding.errorOverlay.errorMessage.setText(R.string.error_network_message)
            }
            showLoadError -> {
                binding.errorOverlay.root.isVisible = true
                binding.errorOverlay.errorTitle.setText(R.string.error_load_title)
                binding.errorOverlay.errorMessage.text = errorMessage
            }
            else -> {
                binding.errorOverlay.root.isVisible = false
            }
        }
    }
}

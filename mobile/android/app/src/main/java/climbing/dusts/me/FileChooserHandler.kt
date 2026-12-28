package climbing.dusts.me

import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts

class FileChooserHandler(activity: ComponentActivity) {

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var allowMultiple: Boolean = false

    private val pickMultipleMedia: ActivityResultLauncher<PickVisualMediaRequest> =
        activity.registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
            deliverResult(uris.toTypedArray())
        }

    private val pickVisualMedia: ActivityResultLauncher<PickVisualMediaRequest> =
        activity.registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
            deliverResult(if (uri != null) arrayOf(uri) else null)
        }

    private val getContentMultiple: ActivityResultLauncher<String> =
        activity.registerForActivityResult(ActivityResultContracts.GetMultipleContents()) { uris ->
            deliverResult(uris.toTypedArray())
        }

    private val getContentSingle: ActivityResultLauncher<String> =
        activity.registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
            deliverResult(if (uri != null) arrayOf(uri) else null)
        }

    fun showFileChooser(
        callback: ValueCallback<Array<Uri>>?,
        params: WebChromeClient.FileChooserParams?,
    ): Boolean {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = callback
        allowMultiple = params?.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE

        val acceptTypes = params?.acceptTypes
            ?.filterNotNull()
            ?.filter { it.isNotBlank() }
            ?: emptyList()
        val wantsImageOrVideo = acceptTypes.isEmpty() ||
            acceptTypes.any { type ->
                type.contains("image", ignoreCase = true) ||
                    type.contains("video", ignoreCase = true) ||
                    type == "*/*"
            }

        if (wantsImageOrVideo) {
            val request = PickVisualMediaRequest.Builder()
                .setMediaType(ActivityResultContracts.PickVisualMedia.ImageAndVideo)
                .build()
            if (allowMultiple) {
                pickMultipleMedia.launch(request)
            } else {
                pickVisualMedia.launch(request)
            }
            return true
        }

        val mime = acceptTypes.firstOrNull() ?: "*/*"
        if (allowMultiple) {
            getContentMultiple.launch(mime)
        } else {
            getContentSingle.launch(mime)
        }
        return true
    }

    private fun deliverResult(uris: Array<Uri>?) {
        filePathCallback?.onReceiveValue(uris)
        filePathCallback = null
    }
}

package com.sniffies.profiles

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import java.io.File

/** Selector de archivos/cámara para cada WebView. El resultado vuelve al callback de la sesión que lo pidió. */
class UploadController(private val activity: Activity) : SessionWebViewFactory.UploadHost {

    private var callback: ValueCallback<Array<Uri>>? = null
    private var pendingSession: String? = null
    private var cameraUri: Uri? = null
    private var pendingPermission: PermissionRequest? = null
    private var pendingGeo: Pair<String, GeolocationPermissions.Callback>? = null

    var launchChooser: ((Intent) -> Unit)? = null
    var requestPermissions: ((Array<String>) -> Unit)? = null

    override fun showFileChooser(
        sessionId: String,
        callback: ValueCallback<Array<Uri>>,
        params: WebChromeClient.FileChooserParams
    ): Boolean {
        this.callback?.onReceiveValue(null)
        this.callback = callback
        pendingSession = sessionId
        cameraUri = null

        val accept = params.acceptTypes?.filter { it.isNotBlank() }.orEmpty()
        val wantsVideo = accept.any { it.startsWith("video/") }
        val wantsImage = accept.isEmpty() || accept.any { it.startsWith("image/") || it == "*/*" }
        val capture = params.isCaptureEnabled

        val content = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = mimeOf(accept)
            if (accept.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, accept.toTypedArray())
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE)
        }

        val extras = mutableListOf<Intent>()
        if (wantsImage || capture) cameraIntent(video = false)?.let { extras.add(it) }
        if (wantsVideo) cameraIntent(video = true)?.let { extras.add(it) }

        val chooser = Intent.createChooser(content, UiLang.t(activity, "Elegir archivo", "Choose file"))
        if (extras.isNotEmpty()) chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extras.toTypedArray())

        return try {
            launchChooser?.invoke(chooser)
            true
        } catch (e: Exception) {
            cancel()
            false
        }
    }

    private fun mimeOf(accept: List<String>): String {
        if (accept.isEmpty()) return "*/*"
        if (accept.size == 1) return accept[0]
        val image = accept.all { it.startsWith("image/") }
        val video = accept.all { it.startsWith("video/") }
        return when {
            image -> "image/*"
            video -> "video/*"
            else -> "*/*"
        }
    }

    private fun cameraIntent(video: Boolean): Intent? {
        val action = if (video) MediaStore.ACTION_VIDEO_CAPTURE else MediaStore.ACTION_IMAGE_CAPTURE
        val intent = Intent(action)
        if (intent.resolveActivity(activity.packageManager) == null) return null
        val dir = File(activity.cacheDir, "uploads").apply { mkdirs() }
        val file = File(dir, if (video) "captura.mp4" else "captura.jpg")
        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", file)
        if (!video) cameraUri = uri
        intent.putExtra(MediaStore.EXTRA_OUTPUT, uri)
        intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return intent
    }

    fun onChooserResult(resultCode: Int, data: Intent?) {
        val cb = callback ?: return
        callback = null
        if (resultCode != Activity.RESULT_OK) {
            cb.onReceiveValue(null)
            return
        }
        val uris = mutableListOf<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
        } else if (data?.data != null) {
            uris.add(data.data!!)
        } else if (cameraUri != null) {
            uris.add(cameraUri!!)
        }
        cb.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
        cameraUri = null
        pendingSession = null
    }

    fun cancel() {
        callback?.onReceiveValue(null)
        callback = null
        cameraUri = null
    }

    override fun requestWebPermission(request: PermissionRequest) {
        val needed = mutableListOf<String>()
        request.resources.forEach { r ->
            if (r == PermissionRequest.RESOURCE_VIDEO_CAPTURE) needed.add(Manifest.permission.CAMERA)
            if (r == PermissionRequest.RESOURCE_AUDIO_CAPTURE) needed.add(Manifest.permission.RECORD_AUDIO)
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(activity, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            request.grant(request.resources)
        } else {
            pendingPermission = request
            requestPermissions?.invoke(missing.toTypedArray())
        }
    }

    fun onRuntimePermissions(granted: Map<String, Boolean>) {
        pendingPermission?.let { req ->
            pendingPermission = null
            val ok = req.resources.all { r ->
                when (r) {
                    PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                        ContextCompat.checkSelfPermission(activity, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                    PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                        ContextCompat.checkSelfPermission(activity, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    else -> true
                }
            }
            if (ok) req.grant(req.resources) else req.deny()
        }
        pendingGeo?.let { (origin, cb) ->
            pendingGeo = null
            val ok = ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
            cb.invoke(origin, ok, false)
        }
    }

    override fun requestGeolocation(origin: String, callback: GeolocationPermissions.Callback) {
        val fine = ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(activity, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (fine || coarse) callback.invoke(origin, true, false)
        else {
            pendingGeo = origin to callback
            requestPermissions?.invoke(
                arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
            )
        }
    }

    fun mediaPermissions(): Array<String> {
        val list = mutableListOf(Manifest.permission.CAMERA)
        if (Build.VERSION.SDK_INT >= 34) {
            list.add(Manifest.permission.READ_MEDIA_IMAGES)
            list.add(Manifest.permission.READ_MEDIA_VIDEO)
            list.add(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED)
        } else if (Build.VERSION.SDK_INT >= 33) {
            list.add(Manifest.permission.READ_MEDIA_IMAGES)
            list.add(Manifest.permission.READ_MEDIA_VIDEO)
        } else {
            list.add(Manifest.permission.READ_EXTERNAL_STORAGE)
        }
        return list.toTypedArray()
    }
}

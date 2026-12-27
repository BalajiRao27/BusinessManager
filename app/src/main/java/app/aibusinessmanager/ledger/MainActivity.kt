package app.aibusinessmanager.ledger

import android.app.Activity
import android.app.AlertDialog
import android.provider.Settings
import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.print.PrintManager
import android.speech.RecognizerIntent
import android.webkit.*
import android.widget.Toast
import android.util.Base64
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.io.IOException
import com.revenuecat.purchases.*
import com.revenuecat.purchases.Package as Offer
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : Activity() {
    lateinit var web: WebView
        private set
    private var offers = emptyList<Offer>()
    private var offerOwner = ""
    private var pendingReport: ByteArray? = null
    @Volatile private var reviewId: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        reviewId = intent.getStringExtra(PaymentAlerts.EXTRA)
        web = WebView(this)
        setContentView(web)
        web.setOnApplyWindowInsetsListener { view, insets ->
            view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop,
                insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            insets
        }
        web.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }
        web.addJavascriptInterface(Bridge(), "Android")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.toString() == BuildConfig.ORIGIN + "/") return false
                if (request.isForMainFrame && url.scheme == "https" && url.host == "wa.me") {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, url))
                    } catch (error: ActivityNotFoundException) {
                        notifyUser("Install WhatsApp or a browser to share")
                    }
                }
                return true
            }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) notifyUser("Cannot reach business server. Check connection and reopen.")
            }
        }
        web.loadUrl(BuildConfig.ORIGIN + "/")
    }

    private fun notifyUser(message: String) = Toast.makeText(this, message, Toast.LENGTH_LONG).show()

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        reviewId = intent.getStringExtra(PaymentAlerts.EXTRA) ?: return
        web.evaluateJavascript("window.openPaymentReview?.()", null)
    }

    private fun notificationSettings() {
        try {
            startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
        } catch (error: ActivityNotFoundException) {
            notifyUser("Open Notification access in Android settings")
        }
    }

    override fun onRequestPermissionsResult(code: Int, permissions: Array<out String>, results: IntArray) {
        super.onRequestPermissionsResult(code, permissions, results)
        if (code == 20) {
            if (results.firstOrNull() == android.content.pm.PackageManager.PERMISSION_GRANTED) notificationSettings()
            else {
                PaymentAlerts.configure(this, null)
                notifyUser("Payment alerts are off. Paste an alert in Match a payment instead.")
            }
        }
    }

    private fun result(message: String, prices: JSONArray = JSONArray()) {
        if (!isDestroyed) web.evaluateJavascript("billingResult(${JSONObject.quote(message)},$prices)", null)
    }

    private fun withAccount(id: String, action: (Purchases) -> Unit) {
        if (BuildConfig.RC_KEY.isBlank()) return result("Play subscriptions not configured")
        if (!Purchases.isConfigured) {
            Purchases.configure(PurchasesConfiguration.Builder(applicationContext, BuildConfig.RC_KEY)
                .appUserID(id).build())
        }
        val client = Purchases.sharedInstance
        if (client.appUserID == id) action(client)
        else client.logInWith(id, onError = { result(it.message) }) { _, _ -> action(client) }
    }

    inner class Bridge {
        @JavascriptInterface fun takePayment(owner: String): String? {
            val id = reviewId ?: return null
            reviewId = null
            val text = PaymentAlerts.take(id, owner)
            if (text == null) runOnUiThread { notifyUser("Alert unavailable. Paste it in Match a payment.") }
            return text
        }

        @JavascriptInterface fun disableAlerts() {
            PaymentAlerts.configure(this@MainActivity, null)
        }

        @JavascriptInterface fun configureAlerts(owner: String) {
            runOnUiThread {
                AlertDialog.Builder(this@MainActivity)
                    .setTitle("Review incoming payments?")
                    .setMessage("Android grants broad notification access. This app checks only supported PhonePe, Google Pay and Paytm alerts. Matching incoming payment text stays in memory for review for up to 15 minutes. Only an approved payment and reference go to your ledger. Alerts are not proof of payment. Turn off here and revoke Android access at any time.")
                    .setNegativeButton("Cancel", null)
                    .setNeutralButton("Turn off") { _, _ ->
                        disableAlerts()
                        notificationSettings()
                    }
                    .setPositiveButton("Enable") { _, _ ->
                        PaymentAlerts.configure(this@MainActivity, owner)
                        if (android.os.Build.VERSION.SDK_INT >= 33 &&
                            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 20)
                        } else notificationSettings()
                    }.show()
            }
        }

        @JavascriptInterface fun plans(id: String) {
            runOnUiThread {
                withAccount(id) { client ->
                    client.getOfferingsWith(onError = { result(it.message) }) { offerings ->
                        offers = offerings.current?.availablePackages.orEmpty()
                        offerOwner = id
                        if (offers.isEmpty()) result("No Play offers available")
                        else result("offers", JSONArray(offers.map {
                            "${it.product.title} · ${it.product.price.formatted} · ${it.packageType.name}"
                        }))
                    }
                }
            }
        }

        @JavascriptInterface fun buy(id: String, index: Int) {
            runOnUiThread {
                val offer = offers.getOrNull(index)
                if (offer == null || offerOwner != id) return@runOnUiThread result("Refresh offers first")
                withAccount(id) { client ->
                    client.purchaseWith(PurchaseParams.Builder(this@MainActivity, offer).build(),
                        onError = { error, cancelled -> result(if (cancelled) "Purchase cancelled" else error.message) }
                    ) { _, _ -> result("sync") }
                }
            }
        }

        @JavascriptInterface fun restore(id: String) {
            runOnUiThread {
                withAccount(id) { client ->
                    client.restorePurchasesWith(onError = { result(it.message) }) { result("sync") }
                }
            }
        }

        @JavascriptInterface fun scanBill() {
            runOnUiThread {
                val picker = Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
                try {
                    startActivityForResult(picker, 2)
                } catch (error: ActivityNotFoundException) {
                    notifyUser("No photo picker available. Paste receipt text instead.")
                }
            }
        }

        @JavascriptInterface fun saveWorkbook(encoded: String) {
            saveReport(encoded, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "ledger.xlsx")
        }

        @JavascriptInterface fun saveGstPdf(encoded: String, month: String) {
            if (!Regex("""\d{4}-(0[1-9]|1[0-2])""").matches(month)) {
                runOnUiThread { notifyUser("Invalid GST month") }
                return
            }
            saveReport(encoded, "application/pdf", "GST-$month.pdf")
        }

        private fun saveReport(encoded: String, mime: String, filename: String) {
            runOnUiThread {
                if (pendingReport != null) return@runOnUiThread notifyUser("Finish saving the previous report first")
                try {
                    pendingReport = Base64.decode(encoded, Base64.DEFAULT)
                    val picker = Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mime)
                        .putExtra(Intent.EXTRA_TITLE, filename)
                    startActivityForResult(picker, 3)
                } catch (error: ActivityNotFoundException) {
                    pendingReport = null
                    notifyUser("No document picker installed")
                } catch (error: IllegalArgumentException) {
                    notifyUser("Invalid report")
                }
            }
        }

        @JavascriptInterface fun dictate(language: String) {
            runOnUiThread {
                val speech = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
                try {
                    startActivityForResult(speech, 1)
                } catch (error: ActivityNotFoundException) {
                    notifyUser("Speech recognition not installed")
                }
            }
        }

        @JavascriptInterface fun printInvoice() {
            runOnUiThread {
                getSystemService(PrintManager::class.java).print("Invoice",
                    web.createPrintDocumentAdapter("Invoice"), null)
            }
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 3) {
            val bytes = pendingReport
            pendingReport = null
            if (resultCode != RESULT_OK) return
            val uri = data?.data
            if (bytes == null || uri == null) return notifyUser("Please export the report again")
            Thread {
                try {
                    val output = contentResolver.openOutputStream(uri) ?: throw IOException("Cannot open file")
                    output.use { it.write(bytes) }
                    runOnUiThread { notifyUser("Report saved") }
                } catch (error: IOException) {
                    runOnUiThread { notifyUser("Could not save report") }
                } catch (error: SecurityException) {
                    runOnUiThread { notifyUser("Cannot write to this location") }
                }
            }.start()
        }
        if (requestCode == 2 && resultCode == RESULT_OK) {
            val uri = data?.data ?: return notifyUser("Choose a receipt image")
            try {
                val image = InputImage.fromFilePath(this, uri)
                val reader = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
                reader.process(image).addOnSuccessListener(this) {
                    web.evaluateJavascript("billResult(${JSONObject.quote(it.text)})", null)
                }.addOnFailureListener(this) {
                    notifyUser("Could not scan receipt. Enter the amount manually.")
                }.addOnCompleteListener { reader.close() }
            } catch (error: IOException) {
                notifyUser("Cannot read this photo")
            } catch (error: SecurityException) {
                notifyUser("Cannot access this photo")
            }
        }
        if (requestCode == 1 && resultCode == RESULT_OK) {
            val phrase = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
            if (phrase != null) web.evaluateJavascript("voiceResult(${JSONObject.quote(phrase)})", null)
        }
    }

    override fun onDestroy() {
        web.destroy()
        super.onDestroy()
    }
}

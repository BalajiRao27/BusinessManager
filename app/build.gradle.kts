plugins {
    id("com.android.application") version "8.13.0"
    id("org.jetbrains.kotlin.android") version "2.2.20"
}

val origin = providers.gradleProperty("appOrigin").orElse("http://127.0.0.1:8751").get()
val publicKey = providers.gradleProperty("revenueCatKey").orElse("").get()
require(origin == "http://127.0.0.1:8751" || origin.matches(Regex("https://[A-Za-z0-9.-]+")))
require(publicKey.isEmpty() || publicKey.matches(Regex("goog_[A-Za-z0-9]+")))

android {
    namespace = "app.aibusinessmanager.ledger"
    compileSdk = 36
    defaultConfig {
        applicationId = "app.aibusinessmanager.ledger"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
        buildConfigField("String", "ORIGIN", "\"$origin\"")
        buildConfigField("String", "RC_KEY", "\"$publicKey\"")
    }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
kotlin { jvmToolchain(17) }
dependencies {
    implementation("com.google.mlkit:text-recognition:16.0.1")
    implementation("com.revenuecat.purchases:purchases:9.10.0")
    androidTestImplementation("androidx.test.ext:junit:1.2.1")
    androidTestImplementation("androidx.test:runner:1.6.2")
}
tasks.register("validateRelease") {
    doLast {
        require(origin.startsWith("https://") && publicKey.isNotBlank()) {
            "Set appOrigin and revenueCatKey before building a release"
        }
    }
}
tasks.matching { it.name == "preReleaseBuild" }.configureEach { dependsOn("validateRelease") }

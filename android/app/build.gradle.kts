plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.devtools.ksp")
}

val diagSecretFile = rootProject.file("local-secrets/diag-webhook.key")
val diagWebhookSecret: String = if (diagSecretFile.exists()) {
    diagSecretFile.readText().trim().replace("\\", "\\\\").replace("\"", "\\\"")
} else {
    ""
}

android {
    namespace = "com.sniffies.profiles"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.sniffies.profiles"
        minSdk = 26
        targetSdk = 35
        versionCode = 18
        versionName = "1.4.7"
        buildConfigField("String", "DIAG_WEBHOOK_SECRET", "\"${diagWebhookSecret}\"")
    }

    buildFeatures {
        viewBinding = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
        }
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")
}

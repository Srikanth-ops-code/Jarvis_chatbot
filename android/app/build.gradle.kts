plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val buildNumber = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()

android {
    namespace = "com.vedit.jarvis"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.vedit.jarvis"
        minSdk = 26
        targetSdk = 35
        versionCode = buildNumber
        versionName = "1.0.$buildNumber"
    }

    signingConfigs {
        create("jarvis") {
            // Created by tools/make_keystore.py in the GitHub build (never stored in the repository).
            storeFile = file("../jarvis-signing.p12")
            storePassword = "jarvis-android"
            keyAlias = "jarvis"
            keyPassword = "jarvis-android"
            storeType = "pkcs12"
        }
    }

    // "full": everything (install from a laptop - Play Protect blocks browser installs of apps
    //         that use accessibility / notification access).
    // "lite": same app without auto-send and message reading - installs straight from the phone.
    flavorDimensions += "edition"
    productFlavors {
        create("full") {
            dimension = "edition"
            buildConfigField("String", "EDITION", "\"full\"")
        }
        create("lite") {
            dimension = "edition"
            versionNameSuffix = "-lite"
            buildConfigField("String", "EDITION", "\"lite\"")
        }
    }
    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("jarvis")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}

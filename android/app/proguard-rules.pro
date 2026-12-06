# PROJECT TITAN Android R8 / ProGuard rules
# Preserve Retrofit / Gson DTO contracts matching /api/v1/*
-keep class com.projecttitan.android.data.api.** { *; }
-keep class com.projecttitan.android.data.local.** { *; }

# Keep Retrofit service interfaces and generic signatures
-keepattributes Signature, InnerClasses, EnclosingMethod
-keep,allowobfuscation,allowshrinking interface retrofit2.Call
-keep,allowobfuscation,allowshrinking class retrofit2.Response
-keep,allowobfuscation,allowshrinking class kotlin.coroutines.Continuation

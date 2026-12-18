# Keep Click to Call Firebase service and entry points
-keep class com.clicktocall.CallFirebaseService { *; }
-keep class com.clicktocall.MainActivity { *; }

# Keep ZXing barcode scanner classes
-keep class com.journeyapps.barcodescanner.** { *; }
-keep class com.google.zxing.** { *; }

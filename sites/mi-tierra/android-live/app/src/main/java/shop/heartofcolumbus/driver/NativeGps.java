package shop.heartofcolumbus.driver;

import android.Manifest;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.WindowManager;
import androidx.webkit.JavaScriptReplyProxy;
import org.json.JSONObject;

/** Foreground GNSS only. Positions go to the trusted driver page in memory and are never logged or stored here. */
final class NativeGps {
    private final Activity activity;
    private final int permissionRequest;
    private final LocationManager manager;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private JavaScriptReplyProxy reply;
    private int watchId;
    private boolean foreground, requesting;
    private LocationListener listener;
    private Runnable timeout;
    NativeGps(Activity activity, int permissionRequest) {
        this.activity = activity;
        this.permissionRequest = permissionRequest;
        manager = activity.getSystemService(LocationManager.class);
    }

    void message(String message, JavaScriptReplyProxy source) {
        if (message == null || !message.matches("(start|stop):[1-9][0-9]{0,8}")) return;
        int id = Integer.parseInt(message.substring(message.indexOf(':') + 1));
        if (message.startsWith("stop:")) {
            if (id == watchId) close();
            return;
        }
        close();
        watchId = id;
        reply = source;
        if (!hasFine()) {
            if (!requesting) {
                requesting = true;
                activity.requestPermissions(new String[]{Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION}, permissionRequest);
            }
        } else startProvider();
    }

    private boolean hasFine() {
        return activity.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
            == PackageManager.PERMISSION_GRANTED;
    }

    void permissionResult() {
        requesting = false;
        if (reply == null) return;
        if (!hasFine()) {
            error(1, "Precise location is required for mileage. Enable precise location for HOC Driver in Android Settings, then retry.", true);
        } else startProvider();
    }

    private void startProvider() {
        if (!foreground || requesting || reply == null || listener != null) return;
        if (!hasFine()) {
            error(1, "Precise location permission was removed. Enable it and retry.", true);
            return;
        }
        try {
            if (manager == null || !manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
                error(2, "Device GPS is off or unavailable. Turn on Location in Android Settings and retry.", true);
                return;
            }
            listener = new LocationListener() {
                @Override public void onLocationChanged(Location location) {
                    if (listener != this || !foreground || reply == null || !hasFine()) return;
                    long age = SystemClock.elapsedRealtimeNanos() - location.getElapsedRealtimeNanos();
                    if (!location.hasAccuracy() || age < 0 || age > 15000000000L) return;
                    cancelTimeout();
                    try {
                        JSONObject coords = new JSONObject().put("latitude", location.getLatitude())
                            .put("longitude", location.getLongitude()).put("accuracy", location.getAccuracy());
                        send(new JSONObject().put("id", watchId).put("type", "position")
                            .put("coords", coords).put("timestamp", location.getTime()));
                    } catch (Exception ignored) {}
                }
                @Override public void onProviderDisabled(String provider) {
                    if (listener == this) {
                        error(2, "GPS was turned off. Stop and review mileage, or turn Location on and reopen the app to resume.", false);
                        stopProvider();
                    }
                }
                @Override public void onProviderEnabled(String provider) {}
                @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            };
            manager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 1000L, 0f, listener, Looper.getMainLooper());
            activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            timeout = () -> {
                if (listener != null && foreground) error(3, "Waiting for a satellite fix. Try outdoors while parked; mileage stays paused until a fix arrives.", false);
            };
            handler.postDelayed(timeout, 15000);
        } catch (SecurityException denied) {
            error(1, "Android denied precise location. Check app permissions and retry.", true);
        } catch (RuntimeException unavailable) {
            error(2, "GPS provider unavailable. Try again or use manual mileage.", true);
        }
    }

    private void send(JSONObject value) {
        if (reply != null) {
            try { reply.postMessage(value.toString()); } catch (RuntimeException ignored) {}
        }
    }
    private void error(int code, String message, boolean terminal) {
        try {
            send(new JSONObject().put("id", watchId).put("type", "error").put("code", code)
                .put("message", message).put("terminal", terminal));
        } catch (Exception ignored) {}
        if (terminal) close();
    }
    private void cancelTimeout() {
        if (timeout != null) handler.removeCallbacks(timeout);
        timeout = null;
    }
    private void stopProvider() {
        cancelTimeout();
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LocationListener old = listener;
        listener = null;
        if (old != null && manager != null) {
            try { manager.removeUpdates(old); } catch (RuntimeException ignored) {}
        }
    }
    void pause() {
        foreground = false;
        if (listener != null) error(2, "GPS paused while app is not visible.", false);
        stopProvider();
    }
    void resume() { foreground = true; startProvider(); }
    void close() {
        stopProvider();
        reply = null;
        watchId = 0;
    }
}

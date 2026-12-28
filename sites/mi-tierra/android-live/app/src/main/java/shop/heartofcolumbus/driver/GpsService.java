package shop.heartofcolumbus.driver;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.ImageView;

/**
 * Lets a mileage run the driver started keep going behind other apps, with a notification showing
 * for as long as it runs. It is started only from the open app and holds no location itself.
 * With the driver's permission it also floats a button that leads back to the app.
 */
public final class GpsService extends Service {
    private static final String CHANNEL = "mileage";
    private static GpsService running;
    private static int bubbleX, bubbleY = -1;
    private ImageView bubble;

    static boolean isRunning() { return running != null; }
    static void start(Context context) { context.startService(new Intent(context, GpsService.class)); }
    static void stop(Context context) { context.stopService(new Intent(context, GpsService.class)); }
    static void appVisible(boolean visible) {
        if (running == null) return;
        if (visible) running.hideBubble(); else running.showBubble();
    }

    private static Intent openApp(Context context) {
        return new Intent(context, MainActivity.class).setAction(Intent.ACTION_MAIN)
            .addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    @Override public int onStartCommand(Intent intent, int flags, int id) {
        try {
            getSystemService(NotificationManager.class).createNotificationChannel(
                new NotificationChannel(CHANNEL, getString(R.string.mileage_channel), NotificationManager.IMPORTANCE_LOW));
            Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_heart_small).setColor(getColor(R.color.green))
                .setContentTitle(getString(R.string.mileage_title)).setContentText(getString(R.string.mileage_text))
                .setContentIntent(PendingIntent.getActivity(this, 0, openApp(this), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT))
                .setOngoing(true).setShowWhen(true).setUsesChronometer(true);
            if (Build.VERSION.SDK_INT >= 31) builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
            if (Build.VERSION.SDK_INT >= 29) startForeground(1, builder.build(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
            else startForeground(1, builder.build());
            running = this;
        } catch (RuntimeException refused) {
            // Without it, tracking falls back to working only while the app is on screen.
            running = null;
            stopSelf();
        }
        return START_NOT_STICKY;
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    @Override public void onDestroy() {
        hideBubble();
        if (running == this) running = null;
        super.onDestroy();
    }

    private void showBubble() {
        if (bubble != null || !Settings.canDrawOverlays(this)) return;
        WindowManager windows = getSystemService(WindowManager.class);
        float density = getResources().getDisplayMetrics().density;
        int size = Math.round(60 * density);
        if (bubbleY < 0) bubbleY = Math.round(180 * density);
        WindowManager.LayoutParams at = new WindowManager.LayoutParams(size, size, WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        at.gravity = Gravity.TOP | Gravity.START;
        at.x = bubbleX;
        at.y = bubbleY;
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(getColor(R.color.green));
        circle.setStroke(Math.round(2 * density), getColor(R.color.cream));
        ImageView view = new ImageView(this);
        view.setBackground(circle);
        view.setImageResource(R.drawable.ic_heart_small);
        view.setColorFilter(getColor(R.color.cream));
        int inset = Math.round(16 * density);
        view.setPadding(inset, inset, inset, inset);
        view.setContentDescription(getString(R.string.open_app));
        view.setOnClickListener(tapped -> {
            try { startActivity(openApp(this)); } catch (RuntimeException ignored) {}
        });
        int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        view.setOnTouchListener(new android.view.View.OnTouchListener() {
            private float downX, downY;
            private int startX, startY;
            private boolean dragging;
            @Override public boolean onTouch(android.view.View touched, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX(); downY = event.getRawY(); startX = at.x; startY = at.y; dragging = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downX, dy = event.getRawY() - downY;
                        if (!dragging && Math.hypot(dx, dy) < slop) return true;
                        dragging = true;
                        bubbleX = at.x = Math.max(0, startX + Math.round(dx));
                        bubbleY = at.y = Math.max(0, startY + Math.round(dy));
                        if (bubble == touched) windows.updateViewLayout(touched, at);
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!dragging) touched.performClick();
                        return true;
                    default: return true;
                }
            }
        });
        try { windows.addView(view, at); bubble = view; } catch (RuntimeException refused) { bubble = null; }
    }
    private void hideBubble() {
        ImageView view = bubble;
        bubble = null;
        if (view == null) return;
        try { getSystemService(WindowManager.class).removeView(view); } catch (RuntimeException ignored) {}
    }
}

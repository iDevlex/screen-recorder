package ru.screen.minirec;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.graphics.Rect;
import android.hardware.display.*;
import android.media.MediaRecorder;
import android.media.projection.*;
import android.net.Uri;
import android.os.*;
import android.view.WindowManager;
import android.widget.Toast;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;

public class Capture extends Service {
    static volatile long since;
    private MediaProjection projection;
    private VirtualDisplay display;
    private MediaRecorder recorder;
    private ParcelFileDescriptor output;
    private Uri file;
    private boolean recording;
    private final MediaProjection.Callback callback=new MediaProjection.Callback(){
        @Override public void onStop(){stopSelf();}
    };
    @Override public IBinder onBind(Intent intent){return null;}
    private void foreground(boolean mic){
        NotificationManager manager=getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel("capture","Запись экрана",NotificationManager.IMPORTANCE_LOW));
        PendingIntent stop=PendingIntent.getService(this,2,new Intent(this,Capture.class).setAction("stop"),PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open=PendingIntent.getActivity(this,1,new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        Notification n=new Notification.Builder(this,"capture").setSmallIcon(android.R.drawable.presence_video_online)
            .setContentTitle("Идёт запись экрана").setOngoing(true).setUsesChronometer(true).setContentIntent(open)
            .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
            .addAction(new Notification.Action.Builder(null,"Остановить",stop).build()).build();
        startForeground(1,n,ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION|(mic?ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE:0));
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        if("stop".equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        if(projection!=null)return START_NOT_STICKY;
        boolean mic=intent.getBooleanExtra("mic",false);
        try{
            foreground(mic);
            Intent token=intent.getParcelableExtra("token",Intent.class);
            projection=getSystemService(MediaProjectionManager.class).getMediaProjection(Activity.RESULT_OK,token);
            projection.registerCallback(callback,new Handler(getMainLooper()));
            Rect bounds=getSystemService(WindowManager.class).getMaximumWindowMetrics().getBounds();
            int fps=intent.getIntExtra("fps",30),size=intent.getIntExtra("size",1080);
            double scale=Math.min(1.0,(double)size/Math.min(bounds.width(),bounds.height()));
            int w=(int)Math.round(bounds.width()*scale/8)*8,h=(int)Math.round(bounds.height()*scale/8)*8;
            ContentValues values=new ContentValues();
            values.put("_display_name","Запись "+LocalDateTime.now().format(DateTimeFormatter.ofPattern("dd.MM.yyyy HH-mm-ss"))+".mp4");
            values.put("relative_path",MainActivity.DIR);values.put("mime_type","video/mp4");values.put("is_pending",1);
            file=getContentResolver().insert(MainActivity.VIDEOS,values);
            output=getContentResolver().openFileDescriptor(file,"rw");
            recorder=new MediaRecorder(this);
            if(mic)recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
            recorder.setVideoSource(MediaRecorder.VideoSource.SURFACE);
            recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
            recorder.setOutputFile(output.getFileDescriptor());
            recorder.setVideoEncoder(MediaRecorder.VideoEncoder.H264);
            recorder.setVideoSize(w,h);recorder.setVideoFrameRate(fps);
            recorder.setVideoEncodingBitRate(Math.max(1200000,(int)(w*h*fps*.085)));
            if(mic){recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);recorder.setAudioEncodingBitRate(96000);recorder.setAudioSamplingRate(48000);}
            recorder.setOnErrorListener((r,what,extra)->stopSelf());
            recorder.setOnInfoListener((r,what,extra)->{if(what==MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED)stopSelf();});
            recorder.prepare();
            display=projection.createVirtualDisplay("MiniRec",w,h,getResources().getConfiguration().densityDpi,DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,recorder.getSurface(),null,null);
            if(display==null)throw new IllegalStateException();
            recorder.start();recording=true;since=System.currentTimeMillis();
        }catch(Exception e){stopSelf();}
        return START_NOT_STICKY;
    }
    @Override public void onDestroy(){
        since=-1;
        boolean ok=false;
        if(recording)try{recorder.stop();ok=true;}catch(RuntimeException ignored){}
        if(display!=null)display.release();
        if(recorder!=null)recorder.release();
        if(projection!=null){projection.unregisterCallback(callback);projection.stop();}
        try{
            if(output!=null)output.close();
            if(file!=null){
                if(ok){ContentValues done=new ContentValues();done.put("is_pending",0);ok=getContentResolver().update(file,done,null,null)>0;}
                else getContentResolver().delete(file,null,null);
            }
        }catch(Exception e){ok=false;}
        since=0;
        stopForeground(STOP_FOREGROUND_REMOVE);
        Toast.makeText(this,ok?"Запись сохранена в Movies/MiniRec":"Не удалось сохранить запись. Попробуйте 720p и 30 FPS.",Toast.LENGTH_LONG).show();
        super.onDestroy();
    }
}

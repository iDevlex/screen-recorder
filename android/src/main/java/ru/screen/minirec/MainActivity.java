package ru.screen.minirec;

import android.app.*;
import android.os.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.media.projection.*;
import android.provider.MediaStore;
import android.webkit.*;
import android.view.WindowInsets;
import android.database.Cursor;
import org.json.*;
import static android.Manifest.permission.*;

public class MainActivity extends Activity {
    private WebView web;
    private volatile boolean pending;
    private int resolution, fps;
    private boolean mic;
    static final String DIR="Movies/MiniRec/";
    static final android.net.Uri VIDEOS=MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        web=new WebView(this);
        web.setOnApplyWindowInsetsListener((view,insets)->{
            android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            view.setPadding(i.left,i.top,i.right,i.bottom);return insets;
        });
        setContentView(web);
        WebSettings s=web.getSettings();
        s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setBlockNetworkLoads(true);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest request){return true;}
        });
        web.addJavascriptInterface(new Bridge(),"AndroidRecorder");
        web.loadUrl("file:///android_asset/index.html");
    }
    private void fail(String message){pending=false;android.widget.Toast.makeText(this,message,android.widget.Toast.LENGTH_LONG).show();}
    private boolean missing(String permission){return checkSelfPermission(permission)!=PackageManager.PERMISSION_GRANTED;}
    private void consent(){
        if(mic && missing(RECORD_AUDIO)){fail("Для записи с микрофоном разрешите доступ к нему");return;}
        MediaProjectionManager manager=getSystemService(MediaProjectionManager.class);
        Intent intent=Build.VERSION.SDK_INT>=34?manager.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()):manager.createScreenCaptureIntent();
        startActivityForResult(intent,9);
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){if(request==8)consent();}
    @Override protected void onActivityResult(int request,int result,Intent data){
        if(request!=9)return;
        pending=false;
        if(result!=RESULT_OK||data==null)return;
        Capture.since=-1;
        try{startForegroundService(new Intent(this,Capture.class).putExtra("token",data).putExtra("mic",mic).putExtra("fps",fps).putExtra("size",resolution));}
        catch(Exception e){Capture.since=0;fail("Не удалось запустить службу записи");}
    }
    public class Bridge {
        @JavascriptInterface public void start(int r,int f,boolean m){runOnUiThread(()->{
            if(pending||Capture.since!=0)return;
            pending=true;resolution=r;fps=f;mic=m;
            java.util.ArrayList<String> permissions=new java.util.ArrayList<>();
            if(m && missing(RECORD_AUDIO))permissions.add(RECORD_AUDIO);
            if(missing(POST_NOTIFICATIONS)&&!getPreferences(0).getBoolean("asked",false)){
                permissions.add(POST_NOTIFICATIONS);getPreferences(0).edit().putBoolean("asked",true).apply();
            }
            if(permissions.isEmpty())consent();else requestPermissions(permissions.toArray(new String[0]),8);
        });}
        @JavascriptInterface public String status(){return String.valueOf(pending?-1:Capture.since);}
        @JavascriptInterface public void stop(){stopService(new Intent(MainActivity.this,Capture.class));}
        @JavascriptInterface public String clips() throws JSONException {
            JSONArray result=new JSONArray();
            try(Cursor c=getContentResolver().query(VIDEOS,new String[]{"_id","_display_name"},"relative_path=? AND is_pending=0 AND owner_package_name=?",new String[]{DIR,getPackageName()},"_id DESC")){
                while(c!=null&&c.moveToNext()) result.put(new JSONObject().put("id",c.getLong(0)).put("name",c.getString(1)));
            }
            return result.toString();
        }
        @JavascriptInterface public void open(long id){runOnUiThread(()->{
            try{startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(ContentUris.withAppendedId(VIDEOS,id),"video/mp4").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));}
            catch(Exception e){fail("Не удалось открыть видео");}
        });}
    }
}

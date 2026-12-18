package com.shenglu.escape;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Locale;

/**
 * Android 原生语音桥接：
 *   - SpeechRecognizer → JS window.ShengluNativeEvents.speech({...})
 *   - TextToSpeech    → JS window.ShengluNativeEvents.tts({...})
 * 共享 Web 版 app.js 的状态机，Android WebView 不需要 Web Speech API。
 */
public class NativeBridge {
    private static final String TTS_DEFAULT_ID = "shenglu";

    private final MainActivity activity;
    private final WebView webView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final TextToSpeech tts;

    private SpeechRecognizer recognizer;
    private boolean recognizing = false;
    private boolean canceled = false;
    private int recognitionGeneration = 0;
    private String pendingListenLang = null;
    private Runnable stopTimeout = null;

    private boolean ttsInitDone = false;
    private boolean ttsReady = false;
    private String pendingTtsText = null;
    private String pendingTtsLang = null;
    private String pendingTtsId = null;
    private double pendingTtsRate = 1.0;

    public NativeBridge(MainActivity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
        this.tts = new TextToSpeech(activity, new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                ttsInitDone = true;
                ttsReady = status == TextToSpeech.SUCCESS;
                if (!ttsReady) {
                    if (pendingTtsId != null) {
                        String id = pendingTtsId;
                        pendingTtsText = null;
                        pendingTtsLang = null;
                        pendingTtsId = null;
                        emitTts("error", id);
                    }
                    return;
                }
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override
                    public void onStart(String utteranceId) {
                        emitTts("start", utteranceId);
                    }

                    @Override
                    public void onDone(String utteranceId) {
                        emitTts("end", utteranceId);
                    }

                    @Override
                    public void onError(String utteranceId) {
                        emitTts("error", utteranceId);
                    }

                    @Override
                    public void onError(String utteranceId, int errorCode) {
                        emitTts("error", utteranceId);
                    }

                    @Override
                    public void onStop(String utteranceId, boolean interrupted) {
                        // 由 JS 主动停止或新播报覆盖时触发，不额外发送事件。
                    }
                });
                if (pendingTtsId != null) {
                    String text = pendingTtsText;
                    String lang = pendingTtsLang;
                    String id = pendingTtsId;
                    double rate = pendingTtsRate;
                    pendingTtsText = null;
                    pendingTtsLang = null;
                    pendingTtsId = null;
                    doSpeak(text, lang, rate, id);
                }
            }
        });
    }

    /* ───────────────────────── 语音播报 ───────────────────────── */

    @JavascriptInterface
    public void speak(final String text, final String lang, final double rate, final String id) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (ttsInitDone && !ttsReady) {
                    emitTts("error", id);
                    return;
                }
                if (!ttsReady) {
                    pendingTtsText = text;
                    pendingTtsLang = lang;
                    pendingTtsRate = rate;
                    pendingTtsId = id;
                    return;
                }
                doSpeak(text, lang, rate, id);
            }
        });
    }

    private void doSpeak(String text, String lang, double rate, String id) {
        String utteranceId = (id == null || id.isEmpty()) ? TTS_DEFAULT_ID : id;
        try {
            if (text == null || text.trim().isEmpty()) {
                emitTts("error", utteranceId);
                return;
            }
            Locale desired = Locale.forLanguageTag(lang == null || lang.isEmpty() ? "zh-CN" : lang);
            int languageResult = tts.setLanguage(desired);
            if (languageResult == TextToSpeech.LANG_MISSING_DATA || languageResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                // 设备没有对应方言/粤语音色时回退到系统普通话语音，保证指令仍能读出来。
                languageResult = tts.setLanguage(Locale.SIMPLIFIED_CHINESE);
            }
            if (languageResult < 0) {
                emitTts("error", utteranceId);
                return;
            }
            tts.setSpeechRate(rate > 0.1 ? (float) rate : 1.0f);
            int result = tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId);
            if (result == TextToSpeech.ERROR) emitTts("error", utteranceId);
        } catch (Exception err) {
            emitTts("error", utteranceId);
        }
    }

    @JavascriptInterface
    public void stopSpeaking() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                pendingTtsText = null;
                pendingTtsLang = null;
                pendingTtsId = null;
                if (ttsReady) {
                    try { tts.stop(); } catch (Exception ignored) { /* 忽略 */ }
                }
            }
        });
    }

    /* ───────────────────────── 语音识别 ───────────────────────── */

    @JavascriptInterface
    public void startListening(final String lang) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingListenLang = lang;
                    activity.requestMicPermission();
                    return;
                }
                pendingListenLang = null;
                doStartListening(lang);
            }
        });
    }

    public void onMicPermissionResult(final boolean granted) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                String lang = pendingListenLang;
                pendingListenLang = null;
                if (granted && lang != null) {
                    doStartListening(lang);
                } else if (!granted) {
                    emitSpeech("error", null, "not-allowed");
                }
            }
        });
    }

    private void doStartListening(String lang) {
        cancelStopTimeout();
        destroyRecognizer();
        boolean available;
        try {
            available = SpeechRecognizer.isRecognitionAvailable(activity);
        } catch (Exception err) {
            available = false;
        }
        if (!available) {
            emitSpeech("error", null, "service-not-allowed");
            return;
        }
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(activity);
        } catch (Exception err) {
            emitSpeech("error", null, "service-not-allowed");
            return;
        }
        recognizing = true;
        canceled = false;
        final int generation = recognitionGeneration;
        recognizer.setRecognitionListener(new RecognitionListener() {
            @Override
            public void onReadyForSpeech(Bundle params) {
                // 收起状态已由 JS 在点击时切换，无需额外事件。
            }

            @Override
            public void onBeginningOfSpeech() {
                // 保持 listening 状态。
            }

            @Override
            public void onRmsChanged(float rmsdB) {
                // 不向界面推送音量，避免车载环境频繁重绘。
            }

            @Override
            public void onBufferReceived(byte[] buffer) {
                // 忽略原始音频缓冲。
            }

            @Override
            public void onEndOfSpeech() {
                // 等待识别结果；识别器会自动结束。
            }

            @Override
            public void onError(int error) {
                if (generation != recognitionGeneration || canceled) return;
                cancelStopTimeout();
                recognizing = false;
                String code = mapSpeechError(error);
                destroyRecognizer();
                emitSpeech("error", null, code);
            }

            @Override
            public void onResults(Bundle results) {
                if (generation != recognitionGeneration || canceled) return;
                cancelStopTimeout();
                recognizing = false;
                ArrayList<String> matches = results == null ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                String text = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
                destroyRecognizer();
                emitSpeech("final", text, null);
            }

            @Override
            public void onPartialResults(Bundle partialResults) {
                if (generation != recognitionGeneration || canceled || !recognizing) return;
                ArrayList<String> matches = partialResults == null ? null : partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                if (matches != null && !matches.isEmpty()) {
                    emitSpeech("partial", matches.get(0), null);
                }
            }

            @Override
            public void onEvent(int eventType, Bundle params) {
                // 忽略扩展事件。
            }
        });

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        String language = (lang == null || lang.isEmpty()) ? "zh-CN" : lang;
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.getPackageName());
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1700L);
        try {
            recognizer.startListening(intent);
        } catch (SecurityException err) {
            recognizing = false;
            destroyRecognizer();
            emitSpeech("error", null, "not-allowed");
        } catch (Exception err) {
            recognizing = false;
            destroyRecognizer();
            emitSpeech("error", null, "service-not-allowed");
        }
    }

    @JavascriptInterface
    public void stopListening() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                if (recognizer != null && recognizing) {
                    try {
                        recognizer.stopListening();
                    } catch (Exception ignored) { /* 忽略 */ }
                    scheduleStopTimeout();
                }
            }
        });
    }

    @JavascriptInterface
    public void cancelListening() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                canceled = true;
                recognizing = false;
                cancelStopTimeout();
                destroyRecognizer();
            }
        });
    }

    private void scheduleStopTimeout() {
        cancelStopTimeout();
        stopTimeout = new Runnable() {
            @Override
            public void run() {
                stopTimeout = null;
                if (!recognizing || canceled) return;
                recognizing = false;
                destroyRecognizer();
                // 某些语音服务 stopListening 后不回调 onResults：让 JS 在已有中间结果上收尾。
                emitSpeech("end", null, null);
            }
        };
        mainHandler.postDelayed(stopTimeout, 2600L);
    }

    private void cancelStopTimeout() {
        if (stopTimeout != null) {
            mainHandler.removeCallbacks(stopTimeout);
            stopTimeout = null;
        }
    }

    private void destroyRecognizer() {
        recognitionGeneration += 1;
        canceled = false;
        if (recognizer != null) {
            try { recognizer.setRecognitionListener(null); } catch (Exception ignored) { /* 忽略 */ }
            try { recognizer.cancel(); } catch (Exception ignored) { /* 忽略 */ }
            try { recognizer.destroy(); } catch (Exception ignored) { /* 忽略 */ }
            recognizer = null;
        }
    }

    private String mapSpeechError(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio-capture";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "not-allowed";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "network";
            case SpeechRecognizer.ERROR_NO_MATCH:
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "no-speech";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "service-not-allowed";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "language-not-supported";
            case SpeechRecognizer.ERROR_CLIENT:
                return "aborted";
            default:
                return "unknown";
        }
    }

    /* ───────────────────────── 屏幕常亮 / 生命周期 ───────────────────────── */

    @JavascriptInterface
    public void pageReady() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                activity.hideSplashFromPage();
            }
        });
    }

    @JavascriptInterface
    public void setKeepScreenOn(final boolean on) {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                try {
                    if (on) {
                        activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    } else {
                        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    }
                } catch (Exception ignored) { /* 忽略 */ }
            }
        });
    }

    public void destroy() {
        mainHandler.post(new Runnable() {
            @Override
            public void run() {
                cancelStopTimeout();
                canceled = true;
                recognizing = false;
                destroyRecognizer();
                try { tts.stop(); } catch (Exception ignored) { /* 忽略 */ }
                try { tts.shutdown(); } catch (Exception ignored) { /* 忽略 */ }
            }
        });
    }

    /* ───────────────────────── 事件回传 ───────────────────────── */

    private void emitSpeech(String type, String text, String error) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", type);
            if (text != null) payload.put("text", text);
            if (error != null) payload.put("error", error);
            emit("speech", payload);
        } catch (Exception ignored) { /* 忽略 */ }
    }

    private void emitTts(String type, String id) {
        try {
            JSONObject payload = new JSONObject();
            payload.put("type", type);
            if (id != null) payload.put("id", id);
            emit("tts", payload);
        } catch (Exception ignored) { /* 忽略 */ }
    }

    private void emit(final String channel, final JSONObject payload) {
        final String script = "(function(){try{if(window.ShengluNativeEvents&&window.ShengluNativeEvents."
                + channel + ")window.ShengluNativeEvents." + channel + "(" + payload.toString() + ");}catch(e){}})();";
        webView.post(new Runnable() {
            @Override
            public void run() {
                try {
                    webView.evaluateJavascript(script, null);
                } catch (Exception ignored) { /* WebView 已销毁 */ }
            }
        });
    }
}

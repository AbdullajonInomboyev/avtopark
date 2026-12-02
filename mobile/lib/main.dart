import 'dart:collection';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

const kSiteUrl = 'http://189.74.100.146:8080/';
const kGreen = Color(0xFF0F6B4F);
const kBg = Color(0xFFF4F7F5);

// Excel hisobotlar sahifada blob orqali yuklanadi. WebView buni o'zi saqlay olmaydi,
// shuning uchun faylni base64 qilib ilovaga uzatamiz.
const _bridgeJs = r'''
(function(){
  if (window.__avtoparkBridge) return; window.__avtoparkBridge = true;
  var orig = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function(){
    var href = this.href || '';
    if ((href.indexOf('blob:') === 0 || href.indexOf('data:') === 0) && this.download) {
      var name = this.download;
      fetch(href).then(function(r){ return r.blob(); }).then(function(b){
        var fr = new FileReader();
        fr.onload = function(){
          window.flutter_inappwebview.callHandler('download', name, String(fr.result).split(',')[1] || '');
        };
        fr.readAsDataURL(b);
      });
      return;
    }
    return orig.call(this);
  };
  var st = document.createElement('style');
  st.textContent = '*{-webkit-tap-highlight-color:transparent}' +
    'body{-webkit-user-select:none;user-select:none;overscroll-behavior-y:none}' +
    'input,textarea,select,[contenteditable]{-webkit-user-select:text;user-select:text}';
  (document.head || document.documentElement).appendChild(st);
})();
''';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(
    statusBarColor: kGreen,
    statusBarIconBrightness: Brightness.light,
    systemNavigationBarColor: Colors.white,
    systemNavigationBarIconBrightness: Brightness.dark,
  ));
  runApp(const AvtoparkApp());
}

class AvtoparkApp extends StatelessWidget {
  const AvtoparkApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Avtopark',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorSchemeSeed: kGreen, scaffoldBackgroundColor: kBg, useMaterial3: true),
      home: const HomePage(),
    );
  }
}

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  InAppWebViewController? _web;
  bool _firstLoad = true; // ochilish ekrani
  bool _offline = false;
  bool _loading = false;
  DateTime? _lastBack;

  Future<void> _saveFile(String name, String b64) async {
    try {
      final bytes = base64Decode(b64);
      final dir = await getApplicationDocumentsDirectory();
      final folder = Directory('${dir.path}/hisobotlar');
      await folder.create(recursive: true);
      final safe = name.replaceAll(RegExp(r'[\\/:*?"<>|]'), '_');
      final file = File('${folder.path}/$safe');
      await file.writeAsBytes(bytes, flush: true);
      if (!mounted) return;
      _showFileSheet(file);
    } catch (e) {
      _snack('Faylni saqlab bo\'lmadi: $e');
    }
  }

  void _showFileSheet(File file) {
    final name = file.path.split('/').last;
    showModalBottomSheet(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Row(children: [
              const Icon(Icons.table_chart_outlined, color: kGreen, size: 32),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const Text('Hisobot tayyor', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600)),
                Text(name, style: const TextStyle(color: Colors.black54), maxLines: 2, overflow: TextOverflow.ellipsis),
              ])),
            ]),
            const SizedBox(height: 16),
            FilledButton.icon(
              style: FilledButton.styleFrom(backgroundColor: kGreen, minimumSize: const Size.fromHeight(48)),
              onPressed: () async {
                Navigator.pop(ctx);
                final r = await OpenFilex.open(file.path);
                if (r.type != ResultType.done) {
                  _snack('Excel faylni ochadigan ilova topilmadi. "Ulashish" orqali yuboring.');
                }
              },
              icon: const Icon(Icons.open_in_new),
              label: const Text('Ochish'),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              onPressed: () {
                Navigator.pop(ctx);
                Share.shareXFiles([XFile(file.path)], text: name);
              },
              icon: const Icon(Icons.share_outlined),
              label: const Text('Ulashish (Telegram va b.)'),
            ),
          ]),
        ),
      ),
    );
  }

  void _snack(String text) {
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _retry() async {
    setState(() {
      _offline = false;
      _loading = true;
    });
    final url = await _web?.getUrl();
    final target = (url == null || url.toString().startsWith('about:')) ? WebUri(kSiteUrl) : url;
    await _web?.loadUrl(urlRequest: URLRequest(url: target));
  }

  Future<void> _onBack() async {
    if (_web != null && !_offline && await _web!.canGoBack()) {
      await _web!.goBack();
      return;
    }
    final now = DateTime.now();
    if (_lastBack == null || now.difference(_lastBack!) > const Duration(seconds: 2)) {
      _lastBack = now;
      _snack('Chiqish uchun yana bir marta bosing');
      return;
    }
    await SystemNavigator.pop();
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _onBack();
      },
      child: Scaffold(
        body: SafeArea(
          bottom: false,
          child: Stack(children: [
            InAppWebView(
              initialUrlRequest: URLRequest(url: WebUri(kSiteUrl)),
              initialUserScripts: UnmodifiableListView([
                UserScript(source: _bridgeJs, injectionTime: UserScriptInjectionTime.AT_DOCUMENT_START),
              ]),
              initialSettings: InAppWebViewSettings(
                javaScriptEnabled: true,
                domStorageEnabled: true,
                databaseEnabled: true,
                supportZoom: false,
                builtInZoomControls: false,
                displayZoomControls: false,
                useWideViewPort: true,
                loadWithOverviewMode: true,
                mixedContentMode: MixedContentMode.MIXED_CONTENT_ALWAYS_ALLOW,
                cacheMode: CacheMode.LOAD_DEFAULT,
                transparentBackground: false,
                overScrollMode: OverScrollMode.NEVER,
                disableLongPressContextMenuOnLinks: true,
                useHybridComposition: true,
              ),
              onWebViewCreated: (c) {
                _web = c;
                c.addJavaScriptHandler(
                  handlerName: 'download',
                  callback: (args) {
                    if (args.length >= 2) _saveFile('${args[0]}', '${args[1]}');
                    return null;
                  },
                );
              },
              onLoadStart: (c, url) => setState(() => _loading = true),
              onLoadStop: (c, url) async {
                await c.evaluateJavascript(source: _bridgeJs);
                if (!mounted) return;
                setState(() {
                  _loading = false;
                  if (!_offline) _firstLoad = false;
                });
              },
              onReceivedError: (c, req, err) {
                if (req.isForMainFrame ?? true) {
                  setState(() {
                    _offline = true;
                    _loading = false;
                    _firstLoad = false;
                  });
                }
              },
              onReceivedHttpError: (c, req, res) {
                if ((req.isForMainFrame ?? false) && (res.statusCode ?? 0) >= 500) {
                  setState(() {
                    _offline = true;
                    _loading = false;
                    _firstLoad = false;
                  });
                }
              },
              shouldOverrideUrlLoading: (c, action) async {
                final uri = action.request.url;
                if (uri == null) return NavigationActionPolicy.ALLOW;
                final site = Uri.parse(kSiteUrl);
                if (uri.host == site.host || uri.scheme == 'about' || uri.scheme == 'blob' || uri.scheme == 'data') {
                  return NavigationActionPolicy.ALLOW;
                }
                return NavigationActionPolicy.CANCEL; // tashqi havolalar ilova ichida ochilmaydi
              },
            ),
            if (_loading && !_firstLoad && !_offline)
              const Positioned(top: 0, left: 0, right: 0, child: LinearProgressIndicator(minHeight: 2, color: kGreen, backgroundColor: Colors.transparent)),
            if (_offline) _OfflineView(onRetry: _retry),
            if (_firstLoad && !_offline) const _SplashView(),
          ]),
        ),
      ),
    );
  }
}

class _SplashView extends StatelessWidget {
  const _SplashView();

  @override
  Widget build(BuildContext context) {
    return Container(
      color: kBg,
      alignment: Alignment.center,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        ClipRRect(borderRadius: BorderRadius.circular(24), child: Image.asset('assets/splash.png', width: 96, height: 96)),
        const SizedBox(height: 18),
        const Text('Avtopark', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: Color(0xFF14201B))),
        const SizedBox(height: 4),
        const Text('Hududgaz Namangan · ATX', style: TextStyle(color: Color(0xFF5B6B63))),
        const SizedBox(height: 28),
        const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.5, color: kGreen)),
      ]),
    );
  }
}

class _OfflineView extends StatelessWidget {
  const _OfflineView({required this.onRetry});
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return Container(
      color: kBg,
      padding: const EdgeInsets.all(32),
      alignment: Alignment.center,
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        Container(
          width: 88,
          height: 88,
          decoration: const BoxDecoration(color: Color(0xFFE7F2ED), shape: BoxShape.circle),
          child: const Icon(Icons.wifi_off_rounded, size: 44, color: kGreen),
        ),
        const SizedBox(height: 20),
        const Text('Internet yo\'q', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Color(0xFF14201B))),
        const SizedBox(height: 8),
        const Text(
          'Serverga ulanib bo\'lmadi. Internetni tekshirib, qayta urinib ko\'ring.',
          textAlign: TextAlign.center,
          style: TextStyle(color: Color(0xFF5B6B63), height: 1.4),
        ),
        const SizedBox(height: 24),
        FilledButton.icon(
          style: FilledButton.styleFrom(backgroundColor: kGreen, minimumSize: const Size(200, 48)),
          onPressed: onRetry,
          icon: const Icon(Icons.refresh),
          label: const Text('Qayta urinish'),
        ),
      ]),
    );
  }
}

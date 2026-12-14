export type GlossaryCategory =
  | "Regime & Tren"
  | "Indikator Teknikal"
  | "Manajemen Risiko"
  | "Order & Eksekusi"
  | "Backtest & Evaluasi";

export interface GlossaryTerm {
  key: string;
  title: string;
  short: string;
  category: GlossaryCategory;
  explanation: string;
  example: string;
  tioUsage: string;
}

export const GLOSSARY_TERMS: GlossaryTerm[] = [
  {
    key: "regime",
    title: "Market Regime (Kondisi Pasar)",
    short: "Cuaca besar pasar: sedang naik kuat, turun, datar, atau berisiko ekstrem.",
    category: "Regime & Tren",
    explanation:
      "Market Regime adalah kondisi umum pergerakan harga. Sama seperti cuaca, strategi yang cocok saat cerah (trending) berbeda dengan saat mendatar (sideways) atau badai (risk-off).",
    example:
      "Saat TRENDING_UP, harga rutin membuat puncak baru. Saat SIDEWAYS, harga hanya bolak-balik di rentang sempit.",
    tioUsage:
      "Agent Tio mengunci strategi berdasarkan regime: Trend Following hanya aktif saat TRENDING_UP, sedangkan Mean Reversion hanya saat SIDEWAYS.",
  },
  {
    key: "trending_up",
    title: "TRENDING_UP / TRENDING_DOWN",
    short: "Pasar bergerak searah dengan momentum yang jelas dan terkonfirmasi.",
    category: "Regime & Tren",
    explanation:
      "TRENDING_UP berarti minat beli mendominasi sehingga harga cenderung terus naik. TRENDING_DOWN berarti tekanan jual mendominasi sehingga harga cenderung turun.",
    example:
      "Jika ADX >= 25, harga di atas MA 200, dan EMA 20 > EMA 50, pasar diklasifikasikan TRENDING_UP.",
    tioUsage:
      "Saat TRENDING_UP, Agent Tio mencari peluang breakout beli. Saat TRENDING_DOWN, strategi beli spot otomatis menahan diri.",
  },
  {
    key: "sideways",
    title: "SIDEWAYS (Konsolidasi)",
    short: "Harga bergerak naik-turun di dalam rentang batas atas & bawah tanpa arah pasti.",
    category: "Regime & Tren",
    explanation:
      "Sideways terjadi saat pembeli dan penjual sama kuat. Membeli di puncak rentang sering berujung nyangkut, sehingga lebih efektif membeli saat harga menyentuh batas bawah dan mulai jenuh jual.",
    example:
      "BTC/IDR bergerak bolak-balik antara Rp 1,48 M sampai Rp 1,52 M selama beberapa jam.",
    tioUsage:
      "Saat SIDEWAYS, strategi sideways_rsi_bb mencari pantulan dari Lower Bollinger Band saat RSI <= 32.",
  },
  {
    key: "risk_off",
    title: "RISK_OFF (Siaga Tinggi)",
    short: "Volatilitas pasar terlalu liar/ekstrem sehingga terlalu berisiko untuk entry baru.",
    category: "Regime & Tren",
    explanation:
      "Saat berita besar atau panic selling terjadi, pergerakan harga menjadi sangat cepat dan tidak menentu. Dalam kondisi ini, menjaga modal lebih penting daripada mengejar profit.",
    example:
      "Jika volatilitas tahunan > 180% atau ATR > 5% per candle 15 menit, pasar masuk mode RISK_OFF.",
    tioUsage:
      "Risk Advisor otomatis memblokir rekomendasi entry baru dan menampilkan peringatan keras saat RISK_OFF.",
  },
  {
    key: "ema_20_50",
    title: "EMA 20 & EMA 50",
    short: "Garis rata-rata harga yang lebih peka pada pergerakan terbaru untuk membaca arah tren jangka pendek-menengah.",
    category: "Indikator Teknikal",
    explanation:
      "Exponential Moving Average (EMA) menghitung harga rata-rata dengan bobot lebih besar di candle terbaru. Jika garis cepat (EMA 20) memotong ke atas garis lambat (EMA 50), itu pertanda momentum naik.",
    example:
      "EMA 20 di Rp 1,51 M memotong ke atas EMA 50 di Rp 1,50 M -> sinyal awal tren naik.",
    tioUsage:
      "Dipakai di grafik candlestick dan sebagai pemicu sinyal strategi Trend Following.",
  },
  {
    key: "ma_200",
    title: "MA 200 (Moving Average 200)",
    short: "Garis tren utama jangka panjang; batas antara pasar sehat (di atas garis) dan lemah (di bawah garis).",
    category: "Indikator Teknikal",
    explanation:
      "Simple Moving Average 200 menghitung rata-rata penutupan 200 candle terakhir. Trader profesional menggunakannya sebagai filter utama agar tidak melawan arus besar.",
    example:
      "Harga BTC/IDR Rp 1,52 M sementara MA 200 di Rp 1,48 M -> struktur masih bullish.",
    tioUsage:
      "Syarat wajib regime TRENDING_UP: harga penutupan candle harus berada di atas MA 200.",
  },
  {
    key: "adx",
    title: "ADX (14) — Kekuatan Tren",
    short: "Mengukur seberapa kuat tren berlangsung (bukan arah naik/turunnya), skala 0–100.",
    category: "Indikator Teknikal",
    explanation:
      "Average Directional Index (ADX) membedakan pasar yang benar-benar bertren vs pasar yang datar. ADX di bawah 20 berarti tren lemah; ADX >= 25 berarti tren cukup kuat.",
    example:
      "ADX = 31 menunjukkan dorongan arah harga sedang solid. ADX = 14 berarti pasar lesu/datar.",
    tioUsage:
      "Agent Tio memakai ambang ADX >= 25 untuk mengaktifkan mode TRENDING_UP.",
  },
  {
    key: "rsi",
    title: "RSI (14) — Relative Strength Index",
    short: "Termometer kecepatan harga (0–100) untuk mendeteksi kondisi jenuh beli atau jenuh jual.",
    category: "Indikator Teknikal",
    explanation:
      "RSI membandingkan rata-rata kenaikan vs penurunan harga selama 14 candle. Di bawah 30–32 sering disebut oversold (terlalu murah/jenuh jual); di atas 70 disebut overbought (terlalu panas/jenuh beli).",
    example:
      "RSI = 28 di pasar sideways menandakan tekanan jual mulai kelelahan dan berpotensi memantul.",
    tioUsage:
      "Strategi Mean Reversion mensyaratkan RSI <= 32 sebelum memberi sinyal beli.",
  },
  {
    key: "atr",
    title: "ATR (14) — Average True Range",
    short: "Mengukur rata-rata rentang gerak harga per candle (volatilitas dalam Rupiah/USDT).",
    category: "Indikator Teknikal",
    explanation:
      "ATR memberi tahu seberapa lebar harga biasanya bergerak naik-turun dalam satu candle 15 menit. Berguna untuk menaruh Stop Loss agar tidak terlalu sempit dan mudah tersapu fluktuasi normal.",
    example:
      "Jika harga BTC Rp 1,5 M dan ATR = Rp 6 juta, rata-rata ayunan per 15 menit adalah sekitar Rp 6 juta.",
    tioUsage:
      "Agent Tio menempatkan Stop Loss/Invalidasi di sekitar Entry - 2 x ATR, dan Target di Entry + 3 x ATR.",
  },
  {
    key: "bollinger_bands",
    title: "Bollinger Bands (BB)",
    short: "Pita batas atas, tengah, dan bawah yang melebar saat ramai dan menyempit saat tenang.",
    category: "Indikator Teknikal",
    explanation:
      "Terdiri dari garis tengah (rata-rata 20 candle) serta pita atas & bawah (2 standar deviasi). Secara statistik, sebagian besar harga bergerak di dalam pita ini.",
    example:
      "Harga menyentuh BB Lower di pasar sideways sering tertarik kembali ke BB Mid (rata-rata tengah).",
    tioUsage:
      "Strategi sideways_rsi_bb membeli di area BB Lower dengan target kembali ke BB Mid.",
  },
  {
    key: "donchian",
    title: "Donchian Channel",
    short: "Harga tertinggi dan terendah dalam 20 atau 10 candle terakhir untuk mendeteksi breakout.",
    category: "Indikator Teknikal",
    explanation:
      "Jika harga mampu ditutup menembus harga tertinggi 20 candle terakhir (Donchian High 20), artinya pembeli berhasil menembus tahanan sebelumnya.",
    example:
      "Tertinggi 20 candle terakhir Rp 1,515 M, lalu candle baru close di Rp 1,520 M -> Donchian Breakout!",
    tioUsage:
      "Salah satu pemicu utama sinyal beli pada strategi trend_donchian_ma.",
  },
  {
    key: "vwap",
    title: "VWAP (Volume-Weighted Average Price)",
    short: "Harga rata-rata wajar yang mempertimbangkan besarnya volume transaksi.",
    category: "Indikator Teknikal",
    explanation:
      "Tidak seperti rata-rata biasa, VWAP memberi bobot lebih tinggi pada harga dengan transaksi besar. Berada di atas VWAP berarti rata-rata pembeli terakhir sedang untung.",
    example:
      "Harga Rp 1,52 M berada di atas VWAP Rp 1,505 M menandakan dominasi pembeli.",
    tioUsage:
      "Strategi trend mewajibkan harga penutupan berada di atas VWAP(20) sebagai filter konfirmasi.",
  },
  {
    key: "volume_zscore",
    title: "Volume Z-Score",
    short: "Mengukur seberapa tidak biasa volume saat ini dibanding rata-rata 20 candle terakhir.",
    category: "Indikator Teknikal",
    explanation:
      "Nilai 0 berarti volume normal. Nilai >= 1 artinya lebih ramai dari biasanya. Nilai >= 2.5 berarti ada lonjakan aktivitas ekstrem (sering terkait berita atau akumulasi/distribusi besar).",
    example:
      "Volume Z-Score = 2.8 menunjukkan volume jauh di atas normal (hanya terjadi <1% waktu).",
    tioUsage:
      "Scanner memicu alert anomali saat Z-Score >= 2.5, dan strategi trend butuh minimal >= 0.5.",
  },
  {
    key: "wyckoff",
    title: "Struktur Wyckoff (Effort vs Result)",
    short: "Membaca apakah volume besar benar-benar menghasilkan pergerakan harga yang sepadan.",
    category: "Indikator Teknikal",
    explanation:
      "CLIMAX_VOLUME menandakan ledakan transaksi (bisa titik balik atau kepanikan). EFFORT_NO_RESULT berarti volume sangat besar tapi badan candle kecil — tanda ada pihak besar yang menahan/menyerap order.",
    example:
      "Volume z-score 3.0 tetapi harga cuma bergerak tipis (body <25% range) -> EFFORT_NO_RESULT.",
    tioUsage:
      "Dipakai untuk mencegah strategi mean reversion membeli saat panic breakdown dan memicu alert di Scanner.",
  },
  {
    key: "entry_price",
    title: "Entry Price (Harga Masuk)",
    short: "Harga referensi atau harga aktual saat Anda membuka posisi beli.",
    category: "Order & Eksekusi",
    explanation:
      "Di Agent Tio, harga entry pada sinyal diambil dari harga penutupan (close) candle 15 menit yang sudah selesai. Saat eksekusi manual di exchange, harga bisa sedikit berbeda karena spread/slippage.",
    example:
      "Sinyal muncul di close candle Rp 1.520.000.000, Anda membeli di Indodax di Rp 1.521.000.000.",
    tioUsage:
      "Menjadi patokan menghitung jarak Stop Loss, Target Profit, dan slippage eksekusi di Jurnal.",
  },
  {
    key: "invalidation_sl",
    title: "Level Invalidasi / Stop Loss (SL)",
    short: "Batas harga di mana analisa dianggap salah dan posisi harus ditutup agar rugi tidak membesar.",
    category: "Manajemen Risiko",
    explanation:
      "Invalidasi adalah jaring pengaman utama. Jika harga turun melewati level ini, artinya skenario awal tidak lagi valid. Menjual saat kena batas ini melindungi modal Anda dari kerugian besar.",
    example:
      "Beli BTC di Rp 1,50 M dengan Stop Loss Rp 1,47 M. Jika turun ke Rp 1,47 M, keluar dengan rugi terukur.",
    tioUsage:
      "Setiap sinyal dan order demo wajib memiliki Level Invalidasi (dihitung otomatis dari ATR/Donchian).",
  },
  {
    key: "target_tp",
    title: "Target Profit / Take Profit (TP)",
    short: "Batas harga atas untuk mengunci keuntungan secara disiplin.",
    category: "Order & Eksekusi",
    explanation:
      "Menentukan target profit sebelum masuk posisi mencegah keserakahan yang membuat profit berubah jadi rugi saat harga berbalik arah.",
    example:
      "Beli di Rp 1,50 M, Stop Loss Rp 1,48 M (risiko Rp 20 jt), Target Profit Rp 1,54 M (untung Rp 40 jt -> R:R 1:2).",
    tioUsage:
      "Simulasi Demo otomatis menutup posisi profit bila harga candle menyentuh/melewati Target Profit.",
  },
  {
    key: "risk_reward",
    title: "Risk : Reward Ratio (R:R) & R-Multiple",
    short: "Perbandingan potensi untung terhadap potensi rugi per transaksi.",
    category: "Manajemen Risiko",
    explanation:
      "Jika risiko Anda Rp 500 ribu dan target profit Rp 1 juta, maka R:R Anda adalah 1:2. Hasil akhir disebut R-Multiple: untung +2R berarti Anda mendapat 2x lipat dari risiko awal.",
    example:
      "Dengan R:R 1:2, menang 40% saja sudah bisa menghasilkan profit jangka panjang!",
    tioUsage:
      "Agent Tio menargetkan rasio minimal 1:1.2 hingga 1:1.5+ dan mencatat R-Multiple tiap transaksi.",
  },
  {
    key: "position_sizing",
    title: "Position Sizing (Fixed Fractional 0,5%–1%)",
    short: "Menghitung berapa banyak koin yang boleh dibeli agar jika kena Stop Loss, modal cuma berkurang maks 0,5–1%.",
    category: "Manajemen Risiko",
    explanation:
      "Kesalahan pemula terbesar adalah masuk dengan modal asal-asalan (all-in). Position sizing menghitung jumlah koin dari rumus: (Modal x %Risiko) / Jarak Entry ke Stop Loss.",
    example:
      "Modal Rp 100 juta, risiko 0,75% (Rp 750 ribu). Jika jarak SL Rp 25 juta/BTC, maka beli maks 0,03 BTC.",
    tioUsage:
      "Kalkulator Order Demo dan Risk Advisor menghitung kuantitas ini secara otomatis untuk Anda.",
  },
  {
    key: "drawdown",
    title: "Drawdown (Penurunan dari Puncak Modal)",
    short: "Seberapa dalam saldo Anda turun dari rekor tertinggi sebelumnya (dalam persen).",
    category: "Manajemen Risiko",
    explanation:
      "Jika saldo pernah mencapai Rp 110 juta lalu turun ke Rp 99 juta, maka drawdown Anda adalah (110 - 99) / 110 = 10%. Mengontrol drawdown penting karena rugi 50% butuh untung +100% hanya untuk balik modal.",
    example:
      "Drawdown 2,5% tergolong sehat; Drawdown >= 10% adalah tanda bahaya untuk berhenti sejenak.",
    tioUsage:
      "Sesuai concept.md, Agent Tio memicu peringatan keras jika drawdown mencapai >= 10%.",
  },
  {
    key: "daily_loss_limit",
    title: "Batas Rugi Harian (2%)",
    short: "Rem darurat harian agar trader tidak melakukan revenge trading saat hari sedang buruk.",
    category: "Manajemen Risiko",
    explanation:
      "Saat rugi berturut-turut dalam satu hari, emosi sering mendorong trader membuka posisi lebih besar untuk 'balas dendam'. Batas 2% memaksa Anda berhenti sampai besok.",
    example:
      "Modal Rp 100 juta, hari ini sudah rugi Rp 2,1 juta (-2,1%) -> stop trading hari ini.",
    tioUsage:
      "Banner risiko dan Risk Advisor otomatis memberi peringatan berhenti jika daily PnL <= -2%.",
  },
  {
    key: "spread_bps",
    title: "Spread (dalam bps / Basis Points)",
    short: "Selisih antara harga jual termurah (ask) dan harga beli tertinggi (bid) di orderbook.",
    category: "Order & Eksekusi",
    explanation:
      "1% = 100 bps (basis points), jadi 10 bps = 0,1%. Semakin kecil spread, semakin murah dan sehat likuiditas pair tersebut. Spread lebar membuat Anda langsung rugi saat baru masuk.",
    example:
      "Bid Rp 1.500.000.000, Ask Rp 1.501.500.000 -> selisih 0,1% = 10 bps (sehat).",
    tioUsage:
      "Pair dengan spread > 40 bps otomatis dilewati oleh filter likuiditas Agent Tio.",
  },
  {
    key: "orderbook_depth",
    title: "Orderbook Depth (Kedalaman Pasar)",
    short: "Total nilai antrean beli & jual di sekitar harga saat ini (±1%).",
    category: "Order & Eksekusi",
    explanation:
      "Pasar dengan depth tebal memungkinkan Anda membeli/menjual nominal besar tanpa menggerakkan harga secara drastis.",
    example:
      "Di Indodax, Agent Tio mensyaratkan minimal kedalaman ±1% sebesar Rp 50 juta agar pair layak ditradingkan.",
    tioUsage:
      "Mencegah sinyal muncul pada koin sepi (illiquid) yang rawan lonjakan harga palsu.",
  },
  {
    key: "slippage_bps",
    title: "Slippage",
    short: "Selisih antara harga yang diharapkan (atau harga sinyal) dengan harga eksekusi sebenarnya.",
    category: "Order & Eksekusi",
    explanation:
      "Slippage terjadi karena jeda waktu eksekusi manual atau orderbook tipis. Selalu perhitungkan slippage saat menguji strategi agar hasil backtest tidak menipu.",
    example:
      "Sinyal di Rp 100.000, eksekusi nyata di Rp 100.150 -> slippage +15 bps (+0,15%).",
    tioUsage:
      "Backtest menambahkan 15 bps per sisi, dan Jurnal mengukur slippage eksekusi manual Anda.",
  },
  {
    key: "unrealized_pnl",
    title: "Unrealized PnL vs Realized PnL",
    short: "Untung/rugi mengambang pada posisi aktif (belum dijual) vs untung/rugi bersih yang sudah cair.",
    category: "Order & Eksekusi",
    explanation:
      "Selama posisi masih OPEN, untung atau rugi berubah terus mengikuti harga pasar (Unrealized PnL). Setelah posisi ditutup (CLOSED) dan dikurangi fee serta pajak, nilainya menjadi Realized PnL.",
    example:
      "Beli ETH, nilai sekarang naik +Rp 300 ribu (Unrealized). Saat dijual dipotong fee/pajak jadi +Rp 250 ribu (Realized).",
    tioUsage:
      "Halaman Demo Trading menampilkan Unrealized PnL secara live setiap candle disimulasikan.",
  },
  {
    key: "fee_tax_id",
    title: "Fee Exchange & Pajak Kripto Indonesia",
    short: "Biaya transaksi exchange (Indodax ~0,30% / Tokocrypto ~0,10%) plus pajak ~0,21% per transaksi.",
    category: "Order & Eksekusi",
    explanation:
      "Trading terlalu sering (overtrading) menggerus modal lewat biaya transaksi bolak-balik (beli + jual). Strategi yang bagus harus tetap untung setelah dikurangi seluruh biaya ini.",
    example:
      "Di Indodax, biaya sekali beli + sekali jual + pajak totalnya sekitar ~1,02% dari nilai transaksi.",
    tioUsage:
      "Simulasi Demo dan Backtest otomatis memotong biaya fee & pajak di setiap transaksi.",
  },
  {
    key: "expectancy_r",
    title: "Expectancy (Nilai Harapan)",
    short: "Rata-rata hasil R-Multiple per transaksi; harus positif (> 0) agar strategi layak dipakai.",
    category: "Backtest & Evaluasi",
    explanation:
      "Walau win rate rendah (misal 40%), strategi tetap untung jika rata-rata profitnya jauh lebih besar dari rata-rata ruginya. Itulah yang diukur oleh Expectancy.",
    example:
      "Expectancy +0,35R artinya secara rata-rata setiap transaksi menghasilkan +0,35 kali risiko awal Anda.",
    tioUsage:
      "Strategi dengan Expectancy <= 0 otomatis diberi label STOP_OR_REVIEW.",
  },
  {
    key: "profit_factor",
    title: "Profit Factor",
    short: "Total keuntungan kotor dibagi total kerugian kotor. Angka > 1,3 menandakan strategi cukup sehat.",
    category: "Backtest & Evaluasi",
    explanation:
      "Jika total seluruh trade menang adalah Rp 15 juta dan total seluruh trade kalah Rp 10 juta, maka Profit Factor = 1,5. Di bawah 1,0 artinya strategi rugi.",
    example:
      "Profit Factor 1,65 jauh lebih sehat daripada 1,02 (terlalu tipis terhadap biaya).",
    tioUsage:
      "Ditampilkan di Backtest Strategi dan ringkasan performa Akun Demo Anda.",
  },
  {
    key: "sharpe_sortino",
    title: "Sharpe & Sortino Ratio",
    short: "Mengukur seberapa mulus keuntungan dibanding guncangan (volatilitas) kurva modal.",
    category: "Backtest & Evaluasi",
    explanation:
      "Sharpe membandingkan return dengan seluruh fluktuasi; Sortino hanya menghukum fluktuasi turun (rugi). Semakin tinggi (> 1,0), semakin nyaman strategi dijalankan tanpa bikin panik.",
    example:
      "Dua strategi sama-sama untung 20%, tapi yang berfluktuasi tenang punya Sharpe lebih tinggi.",
    tioUsage:
      "Dihitung otomatis di tab Strategi & Backtest untuk menilai kualitas risiko-imbal hasil.",
  },
  {
    key: "mfe_mae",
    title: "MFE & MAE (Evaluasi Sinyal)",
    short: "Seberapa jauh harga sempat naik maksimal (MFE) dan turun maksimal (MAE) setelah sinyal muncul.",
    category: "Backtest & Evaluasi",
    explanation:
      "Maximum Favorable Excursion (MFE) mengukur potensi untung puncak yang sempat terjadi. Maximum Adverse Excursion (MAE) mengukur tekanan rugi terdalam sebelum akhirnya berbalik atau kena stop.",
    example:
      "Sinyal ditutup +1,5%, tapi MFE sempat +4% -> berarti target mungkin bisa dioptimalkan.",
    tioUsage:
      "SignalEvaluator mencatat MFE/MAE setelah 16 candle (4 jam) sejak sinyal muncul.",
  },
  {
    key: "walk_forward",
    title: "Walk-Forward & Beli-Tahan BTC Benchmark",
    short: "Uji ketahanan strategi di data baru (out-of-sample) dan membandingkannya dengan sekadar hold BTC.",
    category: "Backtest & Evaluasi",
    explanation:
      "Walk-Forward membagi data historis menjadi beberapa periode berurutan untuk mencegah overfitting (strategi cuma hafal masa lalu). Lalu hasilnya dibandingkan dengan strategi pasif beli-dan-tahan BTC.",
    example:
      "Jika repot trading tapi hasilnya kalah jauh dari sekadar simpan BTC, strategi wajib dihentikan.",
    tioUsage:
      "Agent Tio otomatis memberi rekomendasi STOP_OR_REVIEW jika strategi kalah dari benchmark beli-dan-tahan BTC.",
  },
  {
    key: "timeframe",
    title: "Timeframe (Rentang Waktu per Candle)",
    short: "Durasi pembentukan satu batang candlestick (misalnya 1m, 5m, 15m, 1h, 4h, 1d).",
    category: "Regime & Tren",
    explanation:
      "Setiap satu batang candle mewakili pergerakan harga selama durasi tertentu. Timeframe kecil (1m, 5m) bergerak cepat tapi banyak gerakan palsu (noise); timeframe 15m cocok untuk memantau peluang harian; timeframe besar (1h, 4h, 1d) dipakai melihat arah tren utama.",
    example:
      "Di 15m harga terlihat naik cepat, tetapi jika dicek di 4h ternyata masih di bawah tren turun besar.",
    tioUsage:
      "Sinyal resmi Agent Tio dihitung di 15m (hanya setelah candle close), namun grafik dapat diganti ke 1m sampai 1d untuk analisa konteks.",
  },
];

export const GLOSSARY_MAP: Record<string, GlossaryTerm> = Object.fromEntries(
  GLOSSARY_TERMS.map((t) => [t.key, t])
);

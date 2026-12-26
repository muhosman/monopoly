# Monopoly Topacı

Monopoly oynarken zar yerine kullanılan üç boyutlu topaç çevirici. Hayran yapımıdır, resmî bir ürün değildir. Three.js ile yazıldı, kurulum gerektirmez.

- **Hareket:** iki sayı zarının yerine iki topaç (1–6). Toplam ve çift gösterilir.
- **Soygun:** 100, 200, 50, 50, Kodes, Kodes.
- **Kaçış:** 1 kart, 1 kart, 2 kart, Kodes ×3.

Her topacın altı yüzü eşit olasılıkla gelir. Sonuç `crypto.getRandomValues` ile seçilir, animasyon o yüz üstte kalacak şekilde oynar.

Yüz değerlerini değiştirmek için `main.js` içindeki `DEFS` tablosuna bak.

## Yerelde çalıştırma

```
python3 -m http.server 8765
```

Sonra `http://localhost:8765` adresini aç. `?selftest=1` eklenirse (yalnızca localhost'ta) seçilen yüzün gerçekten üstte kaldığı sınanır.

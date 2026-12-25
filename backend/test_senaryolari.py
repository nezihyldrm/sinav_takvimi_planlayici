"""
Sınav Takvimi Planlayıcı — Yerel (Offline/Mock) ve Canlı (--live) Test Paketi.

Kullanım:
    # Hızlı, internetsiz, her ortamda çalışan yerel testler (Varsayılan):
    cd backend && uv run python test_senaryolari.py

    # Gerçek Gemini API ile canlı 3 yakın sınav + yeniden dengeleme testleri:
    cd backend && uv run python test_senaryolari.py --live
"""

import argparse
from datetime import date, timedelta
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError

import auth_service
import gemini_service
import main as backend_main
from gemini_service import (
    _ders_eslestir,
    _plani_dogrula_ve_duzelt,
    eksik_konulari_karsilastir,
    plan_olustur,
    plani_yeniden_dengele,
)
from schemas import (
    CalismaBloku,
    CalismaPlaniResponse,
    DersGirdisi,
    GunlukPlan,
    HamCalismaBloku,
    HamCalismaPlaniResponse,
    HamGunlukPlan,
    KayitliCalismaBloku,
    KayitliGunlukPlan,
    PlanApiYaniti,
    PlanOlusturIstegi,
    YenidenDengeleIstegi,
    _turkce_kucuk,
    turkiye_bugun,
)


def test_girdi_korumalari():
    print("=== 1. Girdi Korumaları & Ders Eşleştirme (Offline) ===")
    bugun = turkiye_bugun()
    dun = (bugun - timedelta(days=1)).isoformat()
    gelecek_3 = (bugun + timedelta(days=3)).isoformat()
    cok_uzak = (bugun + timedelta(days=400)).isoformat()

    # 1.1 Geçmiş sınav tarihi engellenmeli
    try:
        PlanOlusturIstegi(
            dersler=[DersGirdisi(ad="Kimya", sinav_tarihi=dun, zorluk=3)],
            gunluk_saat=3,
        )
        raise AssertionError("Geçmiş tarih kabul edilmemeliydi!")
    except ValidationError as err:
        assert "geçmişte olamaz" in str(err)
        print("  [OK] Geçmiş sınav tarihi engellendi.")

    # 1.2 Tiresiz / kompakt tarih ('20270105') kesin reddedilmeli (Küçük #22)
    try:
        DersGirdisi(ad="Kimya", sinav_tarihi="20270105", zorluk=3)
        raise AssertionError("Tiresiz YYYYMMDD tarihi kabul edilmemeliydi!")
    except ValidationError as err:
        assert "YYYY-AA-GG" in str(err)
        print("  [OK] Tiresiz tarih ('20270105') kesin olarak reddedildi.")

    # 1.3 Mükerrer ders adı (İ/i duyarlı) engellenmeli
    try:
        PlanOlusturIstegi(
            dersler=[
                DersGirdisi(ad="İstatistik", sinav_tarihi=gelecek_3, zorluk=3),
                DersGirdisi(ad="istatistik", sinav_tarihi=gelecek_3, zorluk=4),
            ],
            gunluk_saat=4,
        )
        raise AssertionError("Mükerrer ders kabul edilmemeliydi!")
    except ValidationError as err:
        assert "birden fazla kez" in str(err)
        print("  [OK] Mükerrer ders adı engellendi.")

    # 1.4 Anlamsız / özel karakterli ders adı engellenmeli
    try:
        DersGirdisi(ad="   ---   ", sinav_tarihi=gelecek_3, zorluk=3)
        raise AssertionError("Boş/özel karakterli ders adı kabul edilmemeliydi!")
    except ValidationError:
        print("  [OK] Anlamsız ders adı engellendi.")

    # 1.5 1 yıldan uzak tarih engellenmeli
    try:
        PlanOlusturIstegi(
            dersler=[DersGirdisi(ad="Fizik", sinav_tarihi=cok_uzak, zorluk=3)],
            gunluk_saat=3,
        )
        raise AssertionError("1 yıldan uzak tarih kabul edilmemeliydi!")
    except ValidationError as err:
        assert "1 yıldan daha uzak" in str(err)
        print("  [OK] 1 yıldan uzak sınav tarihi engellendi.")

    # 1.6 Tekil doğrulanmış blok süresi 90 dk üstü şema düzeyinde reddedilmeli (Açık #1)
    try:
        CalismaBloku(ders="Algoritmalar", konu="Graf", sure_dk=120, odak="Konu Anlatımı")
        raise AssertionError("120 dk tekil blok şemadan geçmemeliydi!")
    except ValidationError:
        print("  [OK] 90 dk üstü (120 dk) doğrulanmış çalışma bloğu Pydantic şemasında reddedildi.")

    # 1.7 Yeniden dengelemede geçmiş sınav otomatik elenmeli
    istek = YenidenDengeleIstegi(
        dersler=[
            DersGirdisi(ad="Biten Ders", sinav_tarihi=dun, zorluk=3),
            DersGirdisi(ad="Kalan Ders", sinav_tarihi=gelecek_3, zorluk=4),
        ],
        gunluk_saat=3,
    )
    assert len(istek.dersler) == 1 and istek.dersler[0].ad == "Kalan Ders"
    print("  [OK] Yeniden dengelemede geçmiş sınav otomatik filtrelendi.")

    # 1.8 Çok uzun başlığa '(Dengelenmiş)' eklense bile 120 karaktere güvenle kırpılmalı
    uzun_baslik = "A" * 118 + " (Dengelenmiş)"
    istek_uzun = YenidenDengeleIstegi(
        baslik=uzun_baslik,
        dersler=[DersGirdisi(ad="Kalan Ders", sinav_tarihi=gelecek_3, zorluk=4)],
        gunluk_saat=3,
    )
    assert len(istek_uzun.baslik) == 120
    print("  [OK] 120 karakteri aşan başlık hatasız kırpıldı.")

    # 1.9 Numaralı / Romen rakamlı ve kısa ders adları kesinlikle birbirine karışmamalı (Q5 / Küçük #22)
    harita = {
        "fizik 1": ("Fizik 1", bugun),
        "matematik": ("Matematik", bugun),
        "organik kimya": ("Organik Kimya", bugun),
        "kimya": ("Kimya", bugun),
        "ağ": ("Ağ", bugun),
    }
    assert _ders_eslestir("Fizik 2", harita) is None
    assert _ders_eslestir("Fizik", harita) is None, "'Fizik' numarasız olduğu için 'Fizik 1' ile eşleşmemeli!"
    assert _ders_eslestir("Fizik I", harita)[0] == "Fizik 1", "Romen rakamı 'Fizik I' -> 'Fizik 1' eşleşmeli!"
    assert _ders_eslestir("Fizik II", harita) is None
    assert _ders_eslestir("Matematik 2", harita) is None, "'Matematik 2' -> 'Matematik' ile eşleşmemeli!"
    assert _ders_eslestir("Organik Kimya Lab", harita)[0] == "Organik Kimya"
    assert _ders_eslestir("Coğrafya", harita) is None
    print("  [OK] Numaralı/Romen rakamlı ders adları ('Fizik' vs 'Fizik 1', 'Matematik 2' vs 'Matematik') ayrıştırıldı.")


def test_cikti_son_kontrol_filtresi():
    print("\n=== 2. Çıktı Son-Kontrol, 95 dk Kırpma, Eksik Ders Tamamlama & Bugün Kapasitesi (Offline) ===")
    bugun = date.today()
    g1 = (bugun + timedelta(days=1)).isoformat()
    g2 = (bugun + timedelta(days=2)).isoformat()
    g3 = (bugun + timedelta(days=3)).isoformat()

    dersler = [
        DersGirdisi(ad="Algoritmalar", sinav_tarihi=g1, zorluk=5),
        DersGirdisi(ad="Veritabanı", sinav_tarihi=g2, zorluk=3),
        DersGirdisi(ad="İşletim Sistemleri", sinav_tarihi=g3, zorluk=4, konular="Süreç Yönetimi, Bellek"),
    ]

    # Kasıtlı sorunlu ham Gemini çıktısı:
    # - Listede olmayan uydurma "Astroloji" dersi var -> reddedilmeli!
    # - g2 gününe sınavı g1'de bitmiş Algoritmalar konmuş -> silinmeli!
    # - Ham blokta 95 dk süre var -> çökmeden 90 dk'ya kırpılmalı (O9)!
    # - "İşletim Sistemleri" unutulmuş -> otomatik en az 1 blok eklenmeli (Orta #16)!
    sahte_ham_plan = HamCalismaPlaniResponse(
        toplam_kalan_gun=99,
        genel_strateji="Test stratejisi",
        gunluk_plan=[
            HamGunlukPlan(
                tarih=g2,
                calisma_bloklari=[
                    HamCalismaBloku(ders="Astroloji", konu="Uydurma Ders", sure_dk=45, odak="Konu Anlatımı"),
                    HamCalismaBloku(ders="Algoritmalar", konu="Sınavı Geçmiş", sure_dk=60, odak="Konu Tekrarı"),
                    HamCalismaBloku(ders="veritabanı", konu="SQL", sure_dk=95, odak="Soru Çözümü"),
                    HamCalismaBloku(ders="Veritabanı", konu="İndeksleme", sure_dk=60, odak="Konu Anlatımı"),
                ],
                gunun_ipucu="İpucu 2",
            ),
            HamGunlukPlan(
                tarih=g1,
                calisma_bloklari=[
                    HamCalismaBloku(ders="Algoritmalar", konu="Son Tekrar (33 dk -> 30 dk inmeli)", sure_dk=33, odak="Konu Tekrarı"),
                    HamCalismaBloku(ders="Algoritmalar", konu="Sınav Günü Fazladan 2. Blok", sure_dk=25, odak="Soru Çözümü"),
                ],
                gunun_ipucu="İpucu 1",
            ),
        ],
    )

    temiz = _plani_dogrula_ve_duzelt(
        ham_plan=sahte_ham_plan,
        dersler=dersler,
        baslangic_iso=bugun.isoformat(),
        gunluk_saat=2.0,  # maks 120 dk
    )

    for gun in temiz.gunluk_plan:
        assert sum(b.sure_dk for b in gun.calisma_bloklari) <= 120
        for b in gun.calisma_bloklari:
            assert 15 <= b.sure_dk <= 90

    g1_gun = next(g for g in temiz.gunluk_plan if g.tarih == g1)
    alg_bloklar = [b for b in g1_gun.calisma_bloklari if b.ders == "Algoritmalar"]
    assert len(alg_bloklar) == 1 and alg_bloklar[0].sure_dk == 30, "Sınav günü en fazla 30 dk tekrar kalmalı!"

    tum_ders_adlari = {b.ders for g in temiz.gunluk_plan for b in g.calisma_bloklari}
    assert "Astroloji" not in tum_ders_adlari
    assert tum_ders_adlari == {"Algoritmalar", "Veritabanı", "İşletim Sistemleri"}, (
        f"Eksik aktif ders tamamlanmadı: {tum_ders_adlari}"
    )
    print("  [OK] 95 dk ham blok 90 dk'ya kırpıldı, uydurma ders elendi ve unutulan 'İşletim Sistemleri' tamamlandı.")

    # 2.2 Bugün zaten 180 dk çalışılmışsa, 4 saatlik (240 dk) günde bugüne en fazla 60 dk eklenmeli (O16)
    bugun_plan = HamCalismaPlaniResponse(
        toplam_kalan_gun=1,
        genel_strateji="Bugün kalan kapasite testi",
        gunluk_plan=[
            HamGunlukPlan(
                tarih=bugun.isoformat(),
                calisma_bloklari=[
                    HamCalismaBloku(ders="Veritabanı", konu="Bölüm 1", sure_dk=90, odak="Konu Anlatımı"),
                    HamCalismaBloku(ders="Veritabanı", konu="Bölüm 2", sure_dk=60, odak="Soru Çözümü"),
                ],
                gunun_ipucu="Kalan kapasiteyi koru.",
            )
        ],
    )
    temiz_bugun = _plani_dogrula_ve_duzelt(
        ham_plan=bugun_plan,
        dersler=[DersGirdisi(ad="Veritabanı", sinav_tarihi=g2, zorluk=3)],
        baslangic_iso=bugun.isoformat(),
        gunluk_saat=4.0,  # 240 dk toplam
        bugun_tamamlanan_dk=180,  # 60 dk boş kapasite kaldı
    )
    bugun_eklenen = sum(b.sure_dk for b in temiz_bugun.gunluk_plan[0].calisma_bloklari)
    assert bugun_eklenen <= 60, f"Bugün kalan 60 dk kapasite aşıldı: {bugun_eklenen}"
    print(f"  [OK] Bugün tamamlanan 180 dk düşüldü; kalan kapasiteye uygun ({bugun_eklenen} dk <= 60 dk) planlandı.")


def test_api_rezervasyon_iade_ve_guvenlik():
    print("\n=== 3. Atomik Kredi Rezervasyonu, Otomatik İade, Idempotency & Türkçe 400/Health (Offline) ===")
    bugun = turkiye_bugun()
    g2 = (bugun + timedelta(days=2)).isoformat()
    client = TestClient(backend_main.app)

    sahte_yanit = CalismaPlaniResponse(
        toplam_kalan_gun=1,
        genel_strateji="Kalan konular dengelendi.",
        gunluk_plan=[
            GunlukPlan(
                tarih=g2,
                calisma_bloklari=[
                    CalismaBloku(ders="Algoritmalar", konu="Dinamik Programlama", sure_dk=60, odak="Soru Çözümü"),
                ],
                gunun_ipucu="Adım adım ilerle.",
            )
        ],
    )

    # 3.1 Mock Gemini ile plani_yeniden_dengele doğrulaması
    istek = YenidenDengeleIstegi(
        baslik="Finaller (Dengelenmiş)",
        dersler=[DersGirdisi(ad="Algoritmalar", sinav_tarihi=g2, zorluk=5)],
        gunluk_saat=2.0,
        tamamlanmayan_konular=["Algoritmalar: Dinamik Programlama (60 dk)"],
    )
    with patch.object(gemini_service, "_takvim_uret", return_value=sahte_yanit):
        sonuc = plani_yeniden_dengele(istek)
        assert sonuc.toplam_kalan_gun == 1
        assert sonuc.gunluk_plan[0].calisma_bloklari[0].ders == "Algoritmalar"
        print("  [OK] Mock Gemini ile plani_yeniden_dengele() akışı doğrulandı.")

    # 3.2 /api/health iç model veya anahtar detaylarını sızdırmamalı (Q3)
    health_resp = client.get("/api/health")
    assert health_resp.status_code == 200
    health_json = health_resp.json()
    assert set(health_json.keys()) == {"durum", "hazir"}, f"Fazladan alan sızdı: {health_json}"
    print("  [OK] /api/health yalnızca {'durum', 'hazir'} döndürdü; model/anahtar bilgisi gizli.")

    # 3.3 Pydantic doğrulama hataları (örn. >12 ders) Türkçe HTTP 400 dönmeli (Q1)
    cok_ders = [{"ad": f"Ders {i}", "sinav_tarihi": g2, "zorluk": 3} for i in range(1, 14)]
    val_resp = client.post(
        "/api/plan-olustur",
        headers={"Authorization": "Bearer sahte-token"},
        json={"dersler": cok_ders, "gunluk_saat": 3},
    )
    assert val_resp.status_code == 400
    assert "en fazla 12 ders" in val_resp.json()["detail"].lower()
    print("  [OK] İngilizce Pydantic hatası yerine Türkçe HTTP 400 mesajı döndü.")

    # 3.4 Gemini 500 hatasında teknik detay gizlenmeli VE rezerve edilen kredi otomatik iade edilmeli (K1 & Açık #5)
    gizli_hata = "SECRET_DB_INTERNAL_PATH_/var/private/password123"
    iade_mock = MagicMock()
    with (
        patch.object(backend_main, "kullaniciyi_dogrula", return_value={"id": "u1", "email": "a@b.com", "access_token": "tok"}),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(backend_main, "kredi_rezerve_et", return_value={"durum": "rezerve_edildi", "anahtar": "u1:istek-1"}),
        patch.object(backend_main, "kredi_iade_et", iade_mock),
        patch.object(backend_main, "plan_olustur", side_effect=ValueError(gizli_hata)),
    ):
        resp = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token", "X-Idempotency-Key": "istek-anahtari-001"},
            json={
                "dersler": [{"ad": "Algoritmalar", "sinav_tarihi": g2, "zorluk": 4}],
                "gunluk_saat": 3,
            },
        )
        assert resp.status_code == 500
        detay = resp.json().get("detail", "")
        assert gizli_hata not in detay, f"Teknik hata metni istemciye sızdı: {detay}"
        assert "kredin iade edildi" in detay.lower()
        iade_mock.assert_called_once_with("u1", "u1:istek-1")
        print("  [OK] Gemini hatasında kredi_iade_et() otomatik çağrıldı ve teknik istisna metni gizlendi.")

    # 3.5 Eşzamanlı ikinci istek (429) Gemini'yi hiç tetiklemeden engellenmeli (K1)
    gemini_mock = MagicMock()
    with (
        patch.object(backend_main, "kullaniciyi_dogrula", return_value={"id": "u1", "email": "a@b.com", "access_token": "tok"}),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(
            backend_main,
            "kredi_rezerve_et",
            side_effect=HTTPException(status_code=429, detail="Şu anda zaten hazırlanan bir planın var."),
        ),
        patch.object(backend_main, "plan_olustur", gemini_mock),
    ):
        resp_kilit = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token"},
            json={
                "dersler": [{"ad": "Algoritmalar", "sinav_tarihi": g2, "zorluk": 4}],
                "gunluk_saat": 3,
            },
        )
        assert resp_kilit.status_code == 429
        gemini_mock.assert_not_called()
        print("  [OK] Eşzamanlı paralel istek (HTTP 429) Gemini çalışmadan veritabanı kilidiyle durduruldu.")

    # 3.6 Başarılı kayıt + aynı X-Idempotency-Key tekrarında önbellekten kredi düşmeden dönmeli (O4)
    tam_kayit_yaniti = PlanApiYaniti(
        id="plan-uuid-1",
        plan_id="plan-uuid-1",
        baslik="Finaller",
        dersler=[DersGirdisi(ad="Algoritmalar", sinav_tarihi=g2, zorluk=4)],
        gunluk_saat=3.0,
        toplam_kalan_gun=1,
        genel_strateji="Strateji",
        created_at="2026-12-21T10:00:00Z",
        kalan_kredi=9,
        gunluk_plan=[
            KayitliGunlukPlan(
                tarih=g2,
                gunun_ipucu="İpucu",
                calisma_bloklari=[
                    KayitliCalismaBloku(
                        id="gorev-uuid-1",
                        ders="Algoritmalar",
                        konu="Graf Teorisi",
                        sure_dk=60,
                        odak="Konu Anlatımı",
                        tamamlandi=False,
                    )
                ],
            )
        ],
    )
    with (
        patch.object(backend_main, "kullaniciyi_dogrula", return_value={"id": "u1", "email": "a@b.com", "access_token": "tok"}),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(backend_main, "kredi_rezerve_et", return_value={"durum": "rezerve_edildi", "anahtar": "u1:idem-1"}),
        patch.object(backend_main, "plan_olustur", return_value=sahte_yanit),
        patch.object(backend_main, "rezerve_plani_kaydet", return_value=tam_kayit_yaniti),
    ):
        resp_ok = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token", "X-Idempotency-Key": "idem-key-0001"},
            json={
                "baslik": "Finaller",
                "dersler": [{"ad": "Algoritmalar", "sinav_tarihi": g2, "zorluk": 4}],
                "gunluk_saat": 3,
            },
        )
        assert resp_ok.status_code == 200
        govde = resp_ok.json()
        assert govde["id"] == "plan-uuid-1"
        assert govde["gunluk_plan"][0]["calisma_bloklari"][0]["id"] == "gorev-uuid-1"

    gemini_tekrar_mock = MagicMock()
    with (
        patch.object(backend_main, "kullaniciyi_dogrula", return_value={"id": "u1", "email": "a@b.com", "access_token": "tok"}),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(backend_main, "kredi_rezerve_et", return_value={"durum": "tekrar_yanit", "yanit": tam_kayit_yaniti}),
        patch.object(backend_main, "plan_olustur", gemini_tekrar_mock),
    ):
        resp_idem = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token", "X-Idempotency-Key": "idem-key-0001"},
            json={
                "baslik": "Finaller",
                "dersler": [{"ad": "Algoritmalar", "sinav_tarihi": g2, "zorluk": 4}],
                "gunluk_saat": 3,
            },
        )
        assert resp_idem.status_code == 200
        assert resp_idem.json()["id"] == "plan-uuid-1"
        gemini_tekrar_mock.assert_not_called()
        print("  [OK] Tek API yanıtında UUID'ler döndü; aynı X-Idempotency-Key tekrarında Gemini çağrılmadan önbellek döndü.")

    # 3.7 K5: Model 24 konudan yalnızca 2'sini döndürürse kalan 22 konu sigmayan_konular içinde eksiksiz raporlanmalı
    yirmi_dort_konu = [
        "Algoritmalar: Dinamik Programlama (60 dk)",
        "Algoritmalar: Doğrusal Programlama (60 dk)",
        "Veritabanı: SQL Sorguları (60 dk)",
        *[f"Algoritmalar: Özel Müfredat Başlığı {chr(65 + idx)} (45 dk)" for idx in range(21)],
    ]
    kismi_ham_plan = HamCalismaPlaniResponse(
        toplam_kalan_gun=1,
        genel_strateji="Dar zamanda öncelikli 2 konu seçildi.",
        gunluk_plan=[
            HamGunlukPlan(
                tarih=g2,
                calisma_bloklari=[
                    HamCalismaBloku(ders="Algoritmalar", konu="Dinamik Programlama", sure_dk=60, odak="Soru Çözümü"),
                    HamCalismaBloku(ders="Veritabanı", konu="SQL Sorguları", sure_dk=60, odak="Konu Tekrarı"),
                ],
                gunun_ipucu="Önce temel konular.",
            )
        ],
    )
    dengele_24 = YenidenDengeleIstegi(
        dersler=[
            DersGirdisi(ad="Algoritmalar", sinav_tarihi=g2, zorluk=5),
            DersGirdisi(ad="Veritabanı", sinav_tarihi=g2, zorluk=4),
        ],
        gunluk_saat=2.0,
        tamamlanmayan_konular=yirmi_dort_konu,
    )
    with patch.object(gemini_service, "_takvim_uret", return_value=kismi_ham_plan):
        sonuc_k5 = plani_yeniden_dengele(dengele_24)
        assert len(sonuc_k5.sigmayan_konular) == 22, (
            f"22 sığmayan konu bekleniyordu, dönen ({len(sonuc_k5.sigmayan_konular)}): {sonuc_k5.sigmayan_konular}"
        )
        assert "Algoritmalar: Doğrusal Programlama (60 dk)" in sonuc_k5.sigmayan_konular
        print("  [OK] K5: 24 konudan sığmayan 22 tanesi ('Doğrusal Programlama' dahil) doğru tespit edildi.")

    # 3.7b K5 (Rakam & 60+ blok): 'Türev 1, 2, 3'ten yalnızca 'Türev 1' dönerse 'Türev 2' ve 'Türev 3' sığmayanlara düşmeli;
    #      60'ı aşan bloklar da uyarısız düşmek yerine sığmayanlar listesine eklenmeli
    altmis_bes_konu = [
        "Matematik: Türev 1 (45 dk)",
        "Matematik: Türev 2 (45 dk)",
        "Matematik: Türev 3 (45 dk)",
        *[f"Matematik: İntegral Uygulaması {idx} (45 dk)" for idx in range(1, 63)],
    ]
    assert len(altmis_bes_konu) == 65
    turev1_ham_plan = HamCalismaPlaniResponse(
        toplam_kalan_gun=1,
        genel_strateji="Yalnızca Türev 1 sığdı.",
        gunluk_plan=[
            HamGunlukPlan(
                tarih=g2,
                calisma_bloklari=[
                    HamCalismaBloku(ders="Matematik", konu="Türev 1", sure_dk=45, odak="Konu Anlatımı"),
                ],
                gunun_ipucu="Adım adım.",
            )
        ],
    )
    dengele_65 = YenidenDengeleIstegi(
        dersler=[DersGirdisi(ad="Matematik", sinav_tarihi=g2, zorluk=5)],
        gunluk_saat=1.5,
        tamamlanmayan_konular=altmis_bes_konu,
    )
    with patch.object(gemini_service, "_takvim_uret", return_value=turev1_ham_plan):
        sonuc_65 = plani_yeniden_dengele(dengele_65)
        assert "Matematik: Türev 1 (45 dk)" not in sonuc_65.sigmayan_konular
        assert "Matematik: Türev 2 (45 dk)" in sonuc_65.sigmayan_konular, "Türev 2 kaçırıldı!"
        assert "Matematik: Türev 3 (45 dk)" in sonuc_65.sigmayan_konular, "Türev 3 kaçırıldı!"
        assert "Matematik: İntegral Uygulaması 62 (45 dk)" in sonuc_65.sigmayan_konular, "60 üstü taşan blok kaçırıldı!"
        assert len(sonuc_65.sigmayan_konular) == 64, (
            f"65 konudan 64'ü sığmayanlarda olmalıydı, dönen: {len(sonuc_65.sigmayan_konular)}"
        )
        print("  [OK] K5: 'Türev 1' varken 'Türev 2' ve 'Türev 3' ile 60'ı aşan 5 taşma bloğu eksiksiz yakalandı (64/65).")

    # 3.8 O16: Aynı gün 2. dengelemede aktif planda biten blok 0 olsa bile diğer planlardaki bugünkü süre hesaba katılmalı
    sahte_gorev_resp = MagicMock(
        status_code=200,
        json=lambda: [
            {"tarih": bugun.isoformat(), "ders": "Algoritmalar", "konu": "Graf", "sure_dk": 60, "tamamlandi": False}
        ],
    )
    with (
        patch.object(auth_service, "_secret_headers", return_value={"apikey": "test"}),
        patch.object(auth_service, "_ayar_al", return_value="https://ornek.supabase.co"),
        patch.object(auth_service, "kullanici_bugun_tamamlanan_dk_getir", return_value=180),
        patch.object(auth_service.requests, "get", return_value=sahte_gorev_resp),
    ):
        ozet_o16 = auth_service.plan_gorev_ozeti_getir(
            user_id="u1",
            plan_id="ikinci-plan-id",
            aktif_dersler=[DersGirdisi(ad="Algoritmalar", sinav_tarihi=g2, zorluk=5)],
            bugun_iso=bugun.isoformat(),
        )
        assert ozet_o16["bugun_tamamlanan_dk"] == 180, f"Tüm planların bugünkü 180 dk süresi korunmadı: {ozet_o16}"
        print("  [OK] O16: Aynı gün 2. dengelemede önceki planda çalışılan 180 dk tüm planlardan toplandı.")


def test_canli_3_yakin_sinav_ve_yeniden_dengele():
    print("\n=== 4. Canlı Gemini Testi: 3 Yakın Sınav + Yeniden Dengeleme (--live) ===")
    bugun = date.today()
    t_alg = (bugun + timedelta(days=3)).isoformat()
    t_isletim = (bugun + timedelta(days=4)).isoformat()
    t_ing = (bugun + timedelta(days=5)).isoformat()

    dersler = [
        DersGirdisi(ad="Algoritmalar", sinav_tarihi=t_alg, zorluk=5, konular="Graf Teorisi, Dinamik Programlama"),
        DersGirdisi(ad="İşletim Sistemleri", sinav_tarihi=t_isletim, zorluk=4, konular="Süreç Yönetimi, Deadlock"),
        DersGirdisi(ad="Teknik İngilizce", sinav_tarihi=t_ing, zorluk=2, konular="Akademik Kelimeler"),
    ]

    # 4.1 Canlı Plan Oluşturma
    plan = plan_olustur(PlanOlusturIstegi(gunluk_saat=3.5, dersler=dersler))
    maks_dk = 210
    ders_dk = {"algoritmalar": 0, "işletim sistemleri": 0, "teknik ingilizce": 0}
    for gun in plan.gunluk_plan:
        assert sum(b.sure_dk for b in gun.calisma_bloklari) <= maks_dk
        for b in gun.calisma_bloklari:
            assert b.sure_dk <= 90
            norm = _turkce_kucuk(b.ders)
            assert norm in ders_dk, f"Listede olmayan ders döndü: {b.ders}"
            ders_dk[norm] += b.sure_dk
    assert ders_dk["algoritmalar"] > 0 and ders_dk["işletim sistemleri"] > 0 and ders_dk["teknik ingilizce"] > 0
    print(f"  [OK] Canlı 3 yakın sınav planı geçti ({plan.toplam_kalan_gun} gün, dağılım: {ders_dk}).")

    # 4.2 Canlı Yeniden Dengeleme (Açık #3)
    dengeli = plani_yeniden_dengele(
        YenidenDengeleIstegi(
            gunluk_saat=3.5,
            dersler=dersler,
            tamamlanmayan_konular=[
                "Algoritmalar: Dinamik Programlama (90 dk)",
                "İşletim Sistemleri: Deadlock (60 dk)",
            ],
            not_aciklama="Bugün iki bloğu yetiştiremedim, kalan günlere yeniden dağıt.",
        )
    )
    assert dengeli.toplam_kalan_gun >= 1
    for gun in dengeli.gunluk_plan:
        assert sum(b.sure_dk for b in gun.calisma_bloklari) <= maks_dk
        for b in gun.calisma_bloklari:
            assert b.sure_dk <= 90
            assert _turkce_kucuk(b.ders) in ders_dk
    print(f"  [OK] Canlı Yeniden Dengeleme geçti ({dengeli.toplam_kalan_gun} gün, strateji: {dengeli.genel_strateji[:80]}...).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Sınav Takvimi Planlayıcı Test Paketi")
    parser.add_argument(
        "--live",
        action="store_true",
        help="Gerçek Gemini API ile canlı 3 yakın sınav ve yeniden dengeleme testlerini de çalıştırır.",
    )
    args = parser.parse_args()

    test_girdi_korumalari()
    test_cikti_son_kontrol_filtresi()
    test_api_rezervasyon_iade_ve_guvenlik()

    if args.live:
        test_canli_3_yakin_sinav_ve_yeniden_dengele()
    else:
        print("\n(Not: Canlı Gemini API testleri için '--live' bayrağıyla çalıştırabilirsiniz.)")

    print("\nTÜM TESTLER BAŞARIYLA TAMAMLANDI!")

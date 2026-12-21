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
from unittest.mock import patch

from fastapi.testclient import TestClient
from pydantic import ValidationError

import gemini_service
import main as backend_main
from gemini_service import _ders_eslestir, _plani_dogrula_ve_duzelt, plan_olustur, plani_yeniden_dengele
from schemas import (
    CalismaBloku,
    CalismaPlaniResponse,
    DersGirdisi,
    GunlukPlan,
    KayitliCalismaBloku,
    KayitliGunlukPlan,
    PlanApiYaniti,
    PlanOlusturIstegi,
    YenidenDengeleIstegi,
    _turkce_kucuk,
    turkiye_bugun,
)


def test_girdi_korumalari():
    print("=== 1. Girdi Korumaları (Offline) ===")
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

    # 1.2 Mükerrer ders adı (İ/i duyarlı) engellenmeli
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

    # 1.3 Anlamsız / özel karakterli ders adı engellenmeli
    try:
        DersGirdisi(ad="   ---   ", sinav_tarihi=gelecek_3, zorluk=3)
        raise AssertionError("Boş/özel karakterli ders adı kabul edilmemeliydi!")
    except ValidationError:
        print("  [OK] Anlamsız ders adı engellendi.")

    # 1.4 1 yıldan uzak tarih engellenmeli
    try:
        PlanOlusturIstegi(
            dersler=[DersGirdisi(ad="Fizik", sinav_tarihi=cok_uzak, zorluk=3)],
            gunluk_saat=3,
        )
        raise AssertionError("1 yıldan uzak tarih kabul edilmemeliydi!")
    except ValidationError as err:
        assert "1 yıldan daha uzak" in str(err)
        print("  [OK] 1 yıldan uzak sınav tarihi engellendi.")

    # 1.5 Tekil blok süresi 90 dk üstü şema düzeyinde reddedilmeli (Açık #1)
    try:
        CalismaBloku(ders="Algoritmalar", konu="Graf", sure_dk=120, odak="Konu Anlatımı")
        raise AssertionError("120 dk tekil blok şemadan geçmemeliydi!")
    except ValidationError:
        print("  [OK] 90 dk üstü (120 dk) çalışma bloğu Pydantic şemasında reddedildi.")

    # 1.6 Yeniden dengelemede geçmiş sınav otomatik elenmeli
    istek = YenidenDengeleIstegi(
        dersler=[
            DersGirdisi(ad="Biten Ders", sinav_tarihi=dun, zorluk=3),
            DersGirdisi(ad="Kalan Ders", sinav_tarihi=gelecek_3, zorluk=4),
        ],
        gunluk_saat=3,
    )
    assert len(istek.dersler) == 1 and istek.dersler[0].ad == "Kalan Ders"
    print("  [OK] Yeniden dengelemede geçmiş sınav otomatik filtrelendi.")

    # 1.7 Çok uzun başlığa '(Dengelenmiş)' eklense bile 120 karaktere güvenle kırpılmalı
    uzun_baslik = "A" * 118 + " (Dengelenmiş)"
    istek_uzun = YenidenDengeleIstegi(
        baslik=uzun_baslik,
        dersler=[DersGirdisi(ad="Kalan Ders", sinav_tarihi=gelecek_3, zorluk=4)],
        gunluk_saat=3,
    )
    assert len(istek_uzun.baslik) == 120
    print("  [OK] 120 karakteri aşan başlık hatasız kırpıldı.")

    # 1.8 Fizik 1 ile Fizik 2 veya tek harfli kısa ders adları birbirine karışmamalı
    harita = {
        "fizik 1": ("Fizik 1", bugun),
        "organik kimya": ("Organik Kimya", bugun),
        "kimya": ("Kimya", bugun),
        "ağ": ("Ağ", bugun),
    }
    assert _ders_eslestir("Fizik 2", harita) is None
    assert _ders_eslestir("Organik Kimya Lab", harita)[0] == "Organik Kimya"
    assert _ders_eslestir("Coğrafya", harita) is None  # 'ağ' alt dizgesiyle yanlış eşleşmemeli!
    print("  [OK] Benzer/kısa ders adları ('Fizik 1' vs 'Fizik 2', 'Ağ' vs 'Coğrafya') çakışmadı.")


def test_cikti_son_kontrol_filtresi():
    print("\n=== 2. Çıktı Son-Kontrol Filtresi (Offline — Açık #1) ===")
    bugun = date.today()
    g1 = (bugun + timedelta(days=1)).isoformat()
    g2 = (bugun + timedelta(days=2)).isoformat()

    dersler = [
        DersGirdisi(ad="Algoritmalar", sinav_tarihi=g1, zorluk=5),
        DersGirdisi(ad="Veritabanı", sinav_tarihi=g2, zorluk=3),
    ]

    # Kasıtlı bozuk çıktı:
    # - Listede olmayan uydurma "Astroloji" dersi var -> reddedilmeli!
    # - g2 gününe sınavı g1'de bitmiş Algoritmalar konmuş -> silinmeli!
    # - Günlük 120 dk sınırı aşılmış -> kırpılmalı!
    sahte_plan = CalismaPlaniResponse(
        toplam_kalan_gun=99,
        genel_strateji="Test stratejisi",
        gunluk_plan=[
            GunlukPlan(
                tarih=g2,
                calisma_bloklari=[
                    CalismaBloku(ders="Astroloji", konu="Uydurma Ders", sure_dk=45, odak="Konu Anlatımı"),
                    CalismaBloku(ders="Algoritmalar", konu="Sınavı Geçmiş", sure_dk=60, odak="Konu Tekrarı"),
                    CalismaBloku(ders="veritabanı", konu="SQL", sure_dk=90, odak="Soru Çözümü"),
                    CalismaBloku(ders="Veritabanı", konu="İndeksleme", sure_dk=60, odak="Konu Anlatımı"),
                ],
                gunun_ipucu="İpucu 2",
            ),
            GunlukPlan(
                tarih=g1,
                calisma_bloklari=[
                    CalismaBloku(ders="Algoritmalar", konu="Son Tekrar (33 dk -> 30 dk inmeli)", sure_dk=33, odak="Konu Tekrarı"),
                    CalismaBloku(ders="Algoritmalar", konu="Sınav Günü Fazladan 2. Blok", sure_dk=25, odak="Soru Çözümü"),
                ],
                gunun_ipucu="İpucu 1",
            ),
        ],
    )

    temiz = _plani_dogrula_ve_duzelt(
        ham_plan=sahte_plan,
        dersler=dersler,
        baslangic_iso=bugun.isoformat(),
        gunluk_saat=2.0,  # maks 120 dk
    )

    assert [g.tarih for g in temiz.gunluk_plan] == [g1, g2]
    assert len(temiz.gunluk_plan[0].calisma_bloklari) == 1, "Sınav gününde aynı dersten 30 dk üstü ikinci blok elenmeli!"
    assert temiz.gunluk_plan[0].calisma_bloklari[0].sure_dk == 30, "33 dk sınav günü bloğu 30 dk'ya indirilmeli!"
    g2_bloklar = temiz.gunluk_plan[1].calisma_bloklari
    assert all(b.ders == "Veritabanı" for b in g2_bloklar), f"Bilinmeyen/yanlış ders geçti: {g2_bloklar}"
    assert sum(b.sure_dk for b in g2_bloklar) <= 120
    assert all(b.sure_dk <= 90 for g in temiz.gunluk_plan for b in g.calisma_bloklari)
    print("  [OK] Uydurma ders ('Astroloji') elendi, ders adı normalize edildi, 90 dk ve günlük sınır korundu.")


def test_mock_yeniden_dengele_ve_guvenli_hata():
    print("\n=== 3. Mock Yeniden Dengeleme & Güvenli 500 Hata Testi (Offline — Açık #3, #5, #6) ===")
    bugun = date.today()
    g2 = (bugun + timedelta(days=2)).isoformat()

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

    # 3.1 Mock Gemini ile plani_yeniden_dengele doğrulaması (internetsiz!)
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

    # 3.2 Beklenmeyen 500 hatasında teknik detayın istemciye sızmadığını doğrula (Açık #5)
    client = TestClient(backend_main.app)
    gizli_hata = "SECRET_DB_INTERNAL_PATH_/var/private/password123"
    with (
        patch.object(backend_main, "kullaniciyi_dogrula", return_value={"id": "u1", "email": "a@b.com", "access_token": "tok"}),
        patch.object(backend_main, "kredi_kontrol_et", return_value=5),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(backend_main, "plan_olustur", side_effect=ValueError(gizli_hata)),
    ):
        resp = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token"},
            json={
                "dersler": [{"ad": "Algoritmalar", "sinav_tarihi": g2, "zorluk": 4}],
                "gunluk_saat": 3,
            },
        )
        assert resp.status_code == 500
        detay = resp.json().get("detail", "")
        assert gizli_hata not in detay, f"Teknik hata metni istemciye sızdı: {detay}"
        assert "beklenmeyen bir sunucu hatası" in detay.lower()
        print("  [OK] 500 hatasında ham istisna metni gizlendi, sade Türkçe mesaj döndü.")

    # 3.3 Başarılı yanıtta görev UUID id'leri tek seferde dönmeli (Bulgu #2)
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
        patch.object(backend_main, "kredi_kontrol_et", return_value=10),
        patch.object(backend_main, "supabase_secret_hazir", return_value=True),
        patch.object(backend_main, "plan_olustur", return_value=sahte_yanit),
        patch.object(backend_main, "plani_kaydet_ve_kredi_dus", return_value=tam_kayit_yaniti),
    ):
        resp_ok = client.post(
            "/api/plan-olustur",
            headers={"Authorization": "Bearer sahte-token"},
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
        print("  [OK] Tek API yanıtında kayıtlı plan ve görev UUID'leri doğrudan döndürüldü.")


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
    test_mock_yeniden_dengele_ve_guvenli_hata()

    if args.live:
        test_canli_3_yakin_sinav_ve_yeniden_dengele()
    else:
        print("\n(Not: Canlı Gemini API testleri için '--live' bayrağıyla çalıştırabilirsiniz.)")

    print("\nTÜM TESTLER BAŞARIYLA TAMAMLANDI!")

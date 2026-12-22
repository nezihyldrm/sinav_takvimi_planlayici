import { Component } from 'react'

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { hataVar: false }
  }

  static getDerivedStateFromError() {
    return { hataVar: true }
  }

  componentDidCatch(error, info) {
    console.error('Arayüz beklenmeyen hata yakaladı:', error, info)
  }

  render() {
    if (this.state.hataVar) {
      return (
        <div className="flex min-h-[100dvh] items-center justify-center p-4">
          <div className="au-card max-w-md p-6 text-center">
            <h1 className="text-lg font-bold" style={{ color: 'var(--text)' }}>
              Beklenmeyen Bir Ekran Hatası Oluştu
            </h1>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--muted)' }}>
              Kayıtlı çalışma planların güvende. Sayfayı yenileyerek kaldığın yerden devam
              edebilirsin.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="au-btn-primary mt-4 cursor-pointer rounded-xl px-5 py-2.5 text-xs font-semibold"
            >
              Sayfayı Yenile
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Boxes, Mail, Lock, Eye, EyeOff, ArrowRight } from 'lucide-react'
import { useApp } from '../context/AppContext'

export default function Login() {
  const { login, loginLoading, authError, setAuthError } = useApp()
  const navigate = useNavigate()
  const [showPw, setShowPw] = useState(false)
  const [email, setEmail] = useState('devang123@madhuram.in')
  const [password, setPassword] = useState('')

  const handleSubmit = async (e) => {
    e.preventDefault()
    setAuthError('')

    try {
      await login({ email, password })
      navigate('/projects')
    } catch {}
  }

  return (
    <div className="grid min-h-screen w-full grid-cols-1 lg:grid-cols-2">
      {/* Left — brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-ink-950 p-12 text-white lg:flex">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #fff 1px, transparent 1px), linear-gradient(to bottom, #fff 1px, transparent 1px)',
            backgroundSize: '40px 40px',
          }}
        />
        <div className="relative flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-500 shadow-lg shadow-brand-500/40">
            <Boxes size={20} className="text-white" />
          </div>
          <span className="font-display text-xl font-bold">Madhuram</span>
        </div>

        <div className="relative max-w-md">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-brand-300">
            Site to settlement, tracked
          </p>
          <h1 className="mt-4 font-display text-4xl font-bold leading-[1.15]">
            Every BOQ line, sample, and PO — one ledger per project.
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-500">
            Madhuram keeps procurement honest: what was ordered, what's used, what's left —
            reconciled against the vendor who supplied it.
          </p>
        </div>

        <div className="relative flex items-center gap-8 text-sm text-ink-500">
          <div>
            <p className="num text-2xl font-bold text-white">1,240+</p>
            <p>BOQ lines tracked</p>
          </div>
          <div className="h-8 w-px bg-white/10" />
          <div>
            <p className="num text-2xl font-bold text-white">86</p>
            <p>Active vendors</p>
          </div>
          <div className="h-8 w-px bg-white/10" />
          <div>
            <p className="num text-2xl font-bold text-white">340</p>
            <p>Live sites</p>
          </div>
        </div>
      </div>

      {/* Right — form */}
      <div className="flex items-center justify-center bg-canvas-50 px-6 py-12">
        <div className="w-full max-w-sm animate-fade-up">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500">
              <Boxes size={18} className="text-white" />
            </div>
            <span className="font-display text-lg font-bold text-ink-950">Madhuram</span>
          </div>

          <h2 className="text-2xl font-bold text-ink-950">Welcome back</h2>
          <p className="mt-1.5 text-sm text-ink-500">Sign in to continue to your projects.</p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-4">
            <div>
              <label className="label">Email address</label>
              <div className="relative">
                <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value)
                    if (authError) setAuthError('')
                  }}
                  className="input pl-10"
                  placeholder="you@company.com"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="label mb-1.5">Password</label>
                <a href="#" className="mb-1.5 text-xs font-medium text-brand-600 hover:text-brand-700">
                  Forgot password?
                </a>
              </div>
              <div className="relative">
                <Lock size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
                <input
                  type={showPw ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    if (authError) setAuthError('')
                  }}
                  className="input pl-10 pr-10"
                  placeholder="••••••••••"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((s) => !s)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink-500/70 hover:text-ink-700"
                >
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {authError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700">
                {authError}
              </div>
            )}

            <label className="flex items-center gap-2 pt-1 text-sm text-ink-600">
              <input type="checkbox" className="h-4 w-4 rounded border-canvas-200 text-brand-500 focus:ring-brand-300" />
              Keep me signed in
            </label>

            <button type="submit" disabled={loginLoading} className="btn-primary w-full py-3">
              {loginLoading ? 'Signing in…' : 'Sign in'}
              {!loginLoading && <ArrowRight size={16} />}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-ink-500">
            Need access to your site?{' '}
            <a href="#" className="font-medium text-brand-600 hover:text-brand-700">
              Contact your admin
            </a>
          </p>
        </div>
      </div>
    </div>
  )
}

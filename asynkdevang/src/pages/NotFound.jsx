import React from 'react'
import { Link } from 'react-router-dom'
import { Compass } from 'lucide-react'

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-canvas-50 text-center">
      <Compass size={28} className="text-ink-500" />
      <h1 className="text-2xl font-bold text-ink-950">Page not found</h1>
      <p className="text-sm text-ink-500">The page you're looking for doesn't exist.</p>
      <Link to="/projects" className="btn-primary mt-2">Back to Projects</Link>
    </div>
  )
}

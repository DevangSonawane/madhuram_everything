import React, { useState } from 'react'
import { Plus } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import { inventory as seedInventory } from '../lib/data'
import { todayKey } from '../lib/dates'

export default function AddInventory() {
  const [items, setItems] = useState(seedInventory)
  const [show, setShow] = useState(false)
  const [form, setForm] = useState({ item: '', quantity: '', unit: 'NOS', location: '' })

  const handleAdd = (e) => {
    e.preventDefault()
    if (!form.item.trim()) return
    setItems((prev) => [
      { ...form, id: `i${prev.length + 1}`, quantity: Number(form.quantity) || 0, updated: todayKey() },
      ...prev,
    ])
    setForm({ item: '', quantity: '', unit: 'NOS', location: '' })
    setShow(false)
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Inventory"
        description="Central stock across stores and sites."
        actions={
          <button onClick={() => setShow(true)} className="btn-primary">
            <Plus size={15} />
            Add Inventory
          </button>
        }
      />

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Item</th>
              <th className="text-right">Quantity</th>
              <th>Unit</th>
              <th>Location</th>
              <th>Updated</th>
            </tr>
          </thead>
          <tbody>
            {items.map((i) => (
              <tr key={i.id}>
                <td className="font-medium text-ink-900">{i.item}</td>
                <td className="num text-right">{i.quantity}</td>
                <td>{i.unit}</td>
                <td>{i.location}</td>
                <td className="num">{i.updated}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={show} onClose={() => setShow(false)} title="Add inventory" description="Record new stock into a store.">
        <form onSubmit={handleAdd} className="space-y-4">
          <div>
            <label className="label">Item name</label>
            <input className="input" value={form.item} onChange={(e) => setForm({ ...form, item: e.target.value })} required autoFocus />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="label">Quantity</label>
              <input type="number" min="0" className="input" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
            </div>
            <div>
              <label className="label">Unit</label>
              <input className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
            </div>
          </div>
          <div>
            <label className="label">Location</label>
            <input className="input" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. D Wing Store" />
          </div>
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShow(false)} className="btn-secondary">Cancel</button>
            <button type="submit" className="btn-primary">Add item</button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Edit3,
  Minus,
  Package,
  Plus,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useKitchen } from '../context/KitchenContext';
import {
  daysUntilDate,
  isItemExpired,
  isItemExpiringSoon,
} from '../lib/plannerEngine';
import type {
  InventoryItem,
  InventoryItemInput,
  StorageLocation,
} from '../types/kitchen';

const CATEGORIES = [
  'Produce',
  'Protein',
  'Grains & Pasta',
  'Canned & Jarred',
  'Dairy & Eggs',
  'Spices & Oils',
  'Frozen Meals & Sides',
  'Bakery',
  'Other',
];

const UNITS = [
  'pcs',
  'bags',
  'boxes',
  'cans',
  'bottles',
  'cups',
  'oz',
  'lb',
  'g',
  'kg',
  'tbsp',
  'bunch',
  'cloves',
];

export function InventoryView() {
  const {
    inventory,
    addInventoryItem,
    updateInventoryItem,
    adjustInventoryQuantity,
    deleteInventoryItem,
    loadStarterKitchen,
  } = useKitchen();

  const [locationFilter, setLocationFilter] = useState<'all' | StorageLocation>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<
    'all' | 'low' | 'expiring' | 'out'
  >('all');
  const [search, setSearch] = useState('');

  // Quick add state
  const [quickName, setQuickName] = useState('');
  const [quickLocation, setQuickLocation] = useState<StorageLocation>('pantry');
  const [quickQty, setQuickQty] = useState(1);
  const [quickUnit, setQuickUnit] = useState('pcs');
  const [quickCategory, setQuickCategory] = useState('Grains & Pasta');
  const [quickAdding, setQuickAdding] = useState(false);

  // Full modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [formState, setFormState] = useState<InventoryItemInput>({
    name: '',
    location: 'pantry',
    category: 'Grains & Pasta',
    quantity: 1,
    unit: 'pcs',
    expiresOn: '',
    lowStockThreshold: 1,
    notes: '',
  });
  const [savingModal, setSavingModal] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const stats = useMemo(() => {
    const pantry = inventory.filter((i) => i.location === 'pantry' && i.quantity > 0).length;
    const freezer = inventory.filter((i) => i.location === 'freezer' && i.quantity > 0).length;
    const fridge = inventory.filter((i) => i.location === 'fridge' && i.quantity > 0).length;
    const lowStock = inventory.filter(
      (i) => i.quantity > 0 && i.quantity <= i.lowStockThreshold
    ).length;
    const expiring = inventory.filter(
      (i) => i.quantity > 0 && (isItemExpiringSoon(i, 7) || isItemExpired(i))
    ).length;
    return { pantry, freezer, fridge, lowStock, expiring };
  }, [inventory]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return inventory.filter((item) => {
      if (locationFilter !== 'all' && item.location !== locationFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (alertFilter === 'low' && (item.quantity === 0 || item.quantity > item.lowStockThreshold))
        return false;
      if (
        alertFilter === 'expiring' &&
        !isItemExpiringSoon(item, 7) &&
        !isItemExpired(item)
      )
        return false;
      if (alertFilter === 'out' && item.quantity > 0) return false;

      if (q) {
        const hay = `${item.name} ${item.category} ${item.notes} ${item.location}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inventory, locationFilter, categoryFilter, alertFilter, search]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim()) return;
    setQuickAdding(true);
    try {
      await addInventoryItem({
        name: quickName.trim(),
        location: quickLocation,
        category: quickCategory,
        quantity: Math.max(0, Number(quickQty) || 1),
        unit: quickUnit,
        expiresOn: '',
        lowStockThreshold: 1,
        notes: '',
      });
      setQuickName('');
      setQuickQty(1);
    } finally {
      setQuickAdding(false);
    }
  };

  const openEditModal = (item: InventoryItem | null) => {
    setEditingItem(item);
    if (item) {
      setFormState({
        name: item.name,
        location: item.location,
        category: item.category,
        quantity: item.quantity,
        unit: item.unit,
        expiresOn: item.expiresOn,
        lowStockThreshold: item.lowStockThreshold,
        notes: item.notes,
      });
    } else {
      setFormState({
        name: '',
        location: locationFilter === 'all' ? 'pantry' : locationFilter,
        category: 'Grains & Pasta',
        quantity: 1,
        unit: 'pcs',
        expiresOn: '',
        lowStockThreshold: 1,
        notes: '',
      });
    }
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim()) return;
    setSavingModal(true);
    try {
      if (editingItem) {
        await updateInventoryItem(editingItem.id, formState);
      } else {
        await addInventoryItem(formState);
      }
      setModalOpen(false);
      setEditingItem(null);
    } finally {
      setSavingModal(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await loadStarterKitchen();
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Pantry &amp; Freezer Inventory
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Track exact quantities across your pantry shelves, deep freezer, and refrigerator to power live recipe suggestions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openEditModal(null)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Detailed Item
        </button>
      </div>

      {/* Summary Strip */}
      <div className="bg-white border border-slate-200 rounded-xl grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-4">
          <p className="text-xs text-slate-500">Pantry Stocked</p>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {stats.pantry}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Freezer Stocked</p>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {stats.freezer}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Fridge Stocked</p>
          <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
            {stats.fridge}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500">Low Stock</p>
          <p className="font-display text-2xl font-bold text-amber-700 mt-1 tabular-nums">
            {stats.lowStock}
          </p>
        </div>
        <div className="p-4 col-span-2 sm:col-span-1">
          <p className="text-xs text-slate-500">Expiring Within 7d</p>
          <p className="font-display text-2xl font-bold text-red-700 mt-1 tabular-nums">
            {stats.expiring}
          </p>
        </div>
      </div>

      {/* Quick-Add Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        <div className="sm:col-span-4">
          <label htmlFor="quick-name" className="block text-xs font-medium text-slate-600 mb-1">
            Quick Add Ingredient
          </label>
          <input
            id="quick-name"
            type="text"
            required
            maxLength={100}
            value={quickName}
            onChange={(e) => setQuickName(e.target.value)}
            placeholder="e.g. Frozen peas, Chickpeas, Soy sauce..."
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="quick-loc" className="block text-xs font-medium text-slate-600 mb-1">
            Location
          </label>
          <select
            id="quick-loc"
            value={quickLocation}
            onChange={(e) => setQuickLocation(e.target.value as StorageLocation)}
            className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          >
            <option value="pantry">Pantry</option>
            <option value="freezer">Freezer</option>
            <option value="fridge">Fridge</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="quick-cat" className="block text-xs font-medium text-slate-600 mb-1">
            Category
          </label>
          <select
            id="quick-cat"
            value={quickCategory}
            onChange={(e) => setQuickCategory(e.target.value)}
            className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-1">
          <label htmlFor="quick-qty" className="block text-xs font-medium text-slate-600 mb-1">
            Qty
          </label>
          <input
            id="quick-qty"
            type="number"
            min={0}
            step="0.5"
            value={quickQty}
            onChange={(e) => setQuickQty(Number(e.target.value))}
            className="w-full px-2.5 py-1.5 text-sm tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          />
        </div>
        <div className="sm:col-span-2">
          <label htmlFor="quick-unit" className="block text-xs font-medium text-slate-600 mb-1">
            Unit
          </label>
          <select
            id="quick-unit"
            value={quickUnit}
            onChange={(e) => setQuickUnit(e.target.value)}
            className="w-full px-2.5 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-1">
          <button
            type="submit"
            disabled={quickAdding}
            className="w-full px-3 py-1.5 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            Add
          </button>
        </div>
      </form>

      {/* Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(
              [
                { id: 'all', label: `All (${inventory.length})` },
                { id: 'pantry', label: 'Pantry' },
                { id: 'freezer', label: 'Freezer' },
                { id: 'fridge', label: 'Fridge' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setLocationFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  locationFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
          >
            <option value="all">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by stock status"
            value={alertFilter}
            onChange={(e) =>
              setAlertFilter(e.target.value as 'all' | 'low' | 'expiring' | 'out')
            }
            className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg text-slate-700"
          >
            <option value="all">All Stock Status</option>
            <option value="expiring">Expiring Soon</option>
            <option value="low">Low Stock</option>
            <option value="out">Out of Stock (0)</option>
          </select>
        </div>

        <div className="relative w-full lg:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter inventory..."
            className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
          />
        </div>
      </div>

      {/* Inventory Table */}
      {inventory.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-xl mx-auto">
          <Package className="w-8 h-8 text-slate-400 mx-auto mb-3" />
          <h2 className="font-display text-lg font-semibold text-slate-900">
            No pantry or freezer items tracked yet
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 mb-6">
            Add ingredients above or load our starter kitchen inventory so the meal planner can recommend dishes from what you own.
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeed()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-emerald-800" />
            {seeding ? 'Loading Starter Kitchen...' : 'Load Starter Kitchen'}
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4 text-right">On Hand</th>
                  <th className="py-3 px-4">Expiry / Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      No inventory items match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => {
                    const days = daysUntilDate(item.expiresOn);
                    const expired = isItemExpired(item);
                    const expiringSoon = isItemExpiringSoon(item, 7);
                    const low =
                      item.quantity > 0 && item.quantity <= item.lowStockThreshold;
                    const out = item.quantity === 0;

                    return (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/80 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <p className="font-medium text-slate-900">{item.name}</p>
                          {item.notes && (
                            <p className="text-xs text-slate-500 truncate max-w-xs">
                              {item.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 capitalize">
                          {item.location}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {item.category}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void adjustInventoryQuantity(item, -1)}
                              disabled={item.quantity <= 0}
                              className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                              aria-label={`Decrease ${item.name} quantity`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="font-mono text-xs font-medium text-slate-900 tabular-nums min-w-[4.5rem] text-center">
                              {item.quantity} {item.unit}
                            </span>
                            <button
                              type="button"
                              onClick={() => void adjustInventoryQuantity(item, 1)}
                              className="w-7 h-7 inline-flex items-center justify-center rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                              aria-label={`Increase ${item.name} quantity`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs tabular-nums">
                          {out ? (
                            <span className="inline-flex items-center gap-1 font-medium text-red-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Out of stock
                            </span>
                          ) : expired ? (
                            <span className="inline-flex items-center gap-1 font-medium text-red-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Expired ({item.expiresOn})
                            </span>
                          ) : expiringSoon && days !== null ? (
                            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Use in {days}d ({item.expiresOn})
                            </span>
                          ) : low ? (
                            <span className="font-medium text-amber-700">
                              Low stock · {item.expiresOn || 'No expiry'}
                            </span>
                          ) : (
                            <span className="text-slate-600">
                              {item.expiresOn ? `Exp ${item.expiresOn}` : 'In stock'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="p-1.5 text-slate-500 hover:text-slate-900 rounded hover:bg-slate-100 cursor-pointer"
                              aria-label={`Edit ${item.name}`}
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteInventoryItem(item.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded hover:bg-red-50 cursor-pointer"
                              aria-label={`Delete ${item.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Detailed Add/Edit Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                {editingItem ? 'Edit Inventory Item' : 'Add Inventory Item'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveModal} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ingredient / Item Name
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={formState.name}
                  onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:border-emerald-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Storage Location
                  </label>
                  <select
                    value={formState.location}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        location: e.target.value as StorageLocation,
                      })
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    <option value="pantry">Pantry</option>
                    <option value="freezer">Freezer</option>
                    <option value="fridge">Fridge</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={formState.category}
                    onChange={(e) =>
                      setFormState({ ...formState, category: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Quantity
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.25"
                    value={formState.quantity}
                    onChange={(e) =>
                      setFormState({ ...formState, quantity: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Unit
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={30}
                    value={formState.unit}
                    onChange={(e) => setFormState({ ...formState, unit: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Expiration Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={formState.expiresOn}
                    onChange={(e) =>
                      setFormState({ ...formState, expiresOn: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Low Stock Alert At
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={formState.lowStockThreshold}
                    onChange={(e) =>
                      setFormState({
                        ...formState,
                        lowStockThreshold: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-sm tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Notes
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={formState.notes}
                  onChange={(e) => setFormState({ ...formState, notes: e.target.value })}
                  placeholder="Brand, freezer shelf, or package notes..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingModal}
                  className="px-5 py-2 text-sm font-semibold text-white bg-emerald-800 hover:bg-emerald-900 disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {savingModal ? 'Saving...' : 'Save Item'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

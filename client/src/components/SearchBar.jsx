import { Search, X } from 'lucide-react'

function SearchBar({ value, onChange, placeholder = 'Search...', label = 'Search' }) {
  return (
    <label className="page-search">
      <Search size={17} aria-hidden="true" />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
      />
      {value && (
        <button type="button" className="clear-search" onClick={() => onChange('')} aria-label="Clear search">
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </label>
  )
}

export default SearchBar

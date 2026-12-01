import { useLocation } from "react-router-dom"
import { useDataset } from "../../context/DatasetContext"
import { datasetSiblings } from "./navConfig.js"

// ダイヤの選択や管理をするページではタブを出さない
const HIDDEN_PATHS = ["/upload", "/datasets", "/account", "/login", "/admin", "/test"]

// 1つの OUD2 から複数のダイヤを取り込んだとき、ダイヤを切り替えるタブ
function DiaTabs() {
  const location = useLocation()
  const { datasets, selectedDataset, selectedDatasetId, setSelectedDatasetId } = useDataset()
  const siblings = datasetSiblings(datasets, selectedDataset)

  if (siblings.length < 2 || HIDDEN_PATHS.some(path => location.pathname.startsWith(path))) {
    return null
  }

  return (
    <div className="ax-dia-tabs" role="tablist" aria-label="ダイヤの切り替え">
      {siblings.map(dataset => (
        <button
          type="button"
          role="tab"
          key={dataset.id}
          aria-selected={dataset.id === selectedDatasetId}
          className={dataset.id === selectedDatasetId ? "on" : ""}
          onClick={() => setSelectedDatasetId(dataset.id)}
        >
          {dataset.diaName || dataset.name}
        </button>
      ))}
    </div>
  )
}

export default DiaTabs

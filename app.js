// ==================== DEFAULTS ====================
const DEFAULTS = {
  COMPANY_LAT: 30.0416855,
  COMPANY_LNG: 31.4859787,
  ALLOWED_RADIUS: 200,
}

// ==================== STATE ====================
const state = {
  companyLat: DEFAULTS.COMPANY_LAT,
  companyLng: DEFAULTS.COMPANY_LNG,
  allowedRadius: DEFAULTS.ALLOWED_RADIUS,
  currentReading: null,
  samples: [],
  riskScore: null,
  decision: null,
  simulatedNetwork: "same",
  watchId: null,
  verificationTimeout: null,
  isVerifying: false,
  debugLog: [],
}

const STORAGE_KEY = "attendance_checkins"

// ==================== DOM REFERENCES ====================
const elements = {
  companyLat: document.getElementById("companyLat"),
  companyLng: document.getElementById("companyLng"),
  allowedRadius: document.getElementById("allowedRadius"),
  simulatedNetwork: document.getElementById("simulatedNetwork"),
  btnGetLocation: document.getElementById("btnGetLocation"),
  btnStartVerification: document.getElementById("btnStartVerification"),
  btnCheckIn: document.getElementById("btnCheckIn"),
  btnReset: document.getElementById("btnReset"),
  btnClearHistory: document.getElementById("btnClearHistory"),
  btnToggleDebug: document.getElementById("btnToggleDebug"),
  currentReading: document.getElementById("currentReading"),
  samplesTableBody: document.getElementById("samplesTableBody"),
  riskScoreValue: document.getElementById("riskScoreValue"),
  riskBadge: document.getElementById("riskBadge"),
  riskScoreBox: document.getElementById("riskScoreBox"),
  decisionBanner: document.getElementById("decisionBanner"),
  decisionContent: document.getElementById("decisionContent"),
  checkInsList: document.getElementById("checkInsList"),
  debugContent: document.getElementById("debugContent"),
  debugLog: document.getElementById("debugLog"),
  debugToggleIcon: document.getElementById("debugToggleIcon"),
  toastContainer: document.getElementById("toastContainer"),
}

// ==================== TOAST SYSTEM ====================
function showToast(message, type = "success") {
  const toast = document.createElement("div")
  toast.className = `toast toast-${type}`
  toast.textContent = message
  elements.toastContainer.appendChild(toast)

  setTimeout(() => {
    toast.classList.add("removing")
    setTimeout(() => toast.remove(), 300)
  }, 3500)
}

// ==================== DEBUG LOGGING ====================
function debugLog(message, isError = false) {
  const timestamp = new Date().toLocaleTimeString()
  const logEntry = `[${timestamp}] ${message}`
  state.debugLog.push(logEntry)

  const logEl = document.createElement("div")
  logEl.className = isError ? "text-red-400" : "text-green-400"
  logEl.textContent = logEntry

  if (elements.debugLog.querySelector(".text-gray-500")) {
    elements.debugLog.innerHTML = ""
  }
  elements.debugLog.appendChild(logEl)
  elements.debugLog.scrollTop = elements.debugLog.scrollHeight
}

// ==================== HAVERSINE DISTANCE ====================
function haversineDistance(lat1, lng1, lat2, lng2) {
  const R = 6371000 // Earth's radius in meters
  const toRad = (deg) => deg * (Math.PI / 180)

  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)

  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))

  return R * c // Distance in meters
}

// ==================== GEOLOCATION OPTIONS ====================
const geoOptions = {
  enableHighAccuracy: true,
  timeout: 12000,
  maximumAge: 0,
}

// ==================== SYNC STATE FROM INPUTS ====================
function syncStateFromInputs() {
  state.companyLat = parseFloat(elements.companyLat.value) || DEFAULTS.COMPANY_LAT
  state.companyLng = parseFloat(elements.companyLng.value) || DEFAULTS.COMPANY_LNG
  state.allowedRadius = parseFloat(elements.allowedRadius.value) || DEFAULTS.ALLOWED_RADIUS
  state.simulatedNetwork = elements.simulatedNetwork.value
}

// ==================== GET SINGLE LOCATION ====================
function getLocation() {
  if (!navigator.geolocation) {
    showToast("Geolocation is not supported by this browser", "error")
    debugLog("ERROR: Geolocation not supported", true)
    return
  }

  // Sync state from inputs before getting location
  syncStateFromInputs()

  debugLog("Requesting single location...")
  showToast("Getting location...", "warning")

  navigator.geolocation.getCurrentPosition(
    (position) => {
      const reading = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp,
      }

      state.currentReading = reading
      updateCurrentReadingDisplay()
      showToast("Location retrieved successfully", "success")
      debugLog(`Location: ${reading.lat.toFixed(6)}, ${reading.lng.toFixed(6)} (±${reading.accuracy.toFixed(1)}m)`)
    },
    (error) => {
      handleGeoError(error)
    },
    geoOptions
  )
}

// ==================== START VERIFICATION ====================
function startVerification() {
  if (!navigator.geolocation) {
    showToast("Geolocation is not supported by this browser", "error")
    debugLog("ERROR: Geolocation not supported", true)
    return
  }

  if (state.isVerifying) {
    showToast("Verification already in progress", "warning")
    return
  }

  // Read current settings
  syncStateFromInputs()

  state.isVerifying = true
  state.samples = []
  state.riskScore = null
  state.decision = null

  elements.btnStartVerification.disabled = true
  elements.btnStartVerification.textContent = "Collecting samples..."
  elements.btnCheckIn.disabled = true

  debugLog("Starting verification (3 samples / 12 sec)...")
  showToast("Starting verification...", "warning")

  updateSamplesTable()
  updateRiskDisplay()
  updateDecisionDisplay()

  // Use watchPosition to collect samples
  state.watchId = navigator.geolocation.watchPosition(
    (position) => {
      if (state.samples.length >= 3) return

      const sample = {
        lat: position.coords.latitude,
        lng: position.coords.longitude,
        accuracy: position.coords.accuracy,
        timestamp: position.timestamp,
      }

      // Calculate distance to company
      sample.distance = haversineDistance(sample.lat, sample.lng, state.companyLat, state.companyLng)

      state.samples.push(sample)
      state.currentReading = sample

      updateCurrentReadingDisplay()
      updateSamplesTable()

      debugLog(`Sample ${state.samples.length}: ${sample.lat.toFixed(6)}, ${sample.lng.toFixed(6)} (±${sample.accuracy.toFixed(1)}m, dist: ${sample.distance.toFixed(1)}m)`)

      if (state.samples.length >= 3) {
        finishVerification()
      }
    },
    (error) => {
      handleGeoError(error)
      finishVerification(true)
    },
    geoOptions
  )

  // Timeout after 12 seconds
  state.verificationTimeout = setTimeout(() => {
    if (state.isVerifying) {
      debugLog("Verification timeout reached")
      if (state.samples.length > 0) {
        finishVerification()
      } else {
        showToast("Could not collect any samples", "error")
        finishVerification(true)
      }
    }
  }, 12000)
}

// ==================== FINISH VERIFICATION ====================
function finishVerification(hasError = false) {
  if (state.watchId !== null) {
    navigator.geolocation.clearWatch(state.watchId)
    state.watchId = null
  }

  if (state.verificationTimeout) {
    clearTimeout(state.verificationTimeout)
    state.verificationTimeout = null
  }

  state.isVerifying = false
  elements.btnStartVerification.disabled = false
  elements.btnStartVerification.textContent = "Start Verification (3 samples / 12 sec)"

  if (hasError || state.samples.length === 0) {
    state.riskScore = 100
    state.decision = "blocked"
    updateRiskDisplay()
    updateDecisionDisplay()
    showToast("Verification failed", "error")
    return
  }

  // Calculate risk score and decision
  const result = calculateRiskScore()
  state.riskScore = result.risk

  // Determine decision
  const bestSample = getBestSample()
  const isInside = bestSample.distance <= state.allowedRadius

  state.decision = determineDecision(state.riskScore, isInside, bestSample.accuracy)

  updateRiskDisplay()
  updateDecisionDisplay()

  // Enable check-in button only if allowed
  elements.btnCheckIn.disabled = state.decision !== "allowed"

  debugLog(`Verification complete. Risk: ${state.riskScore}, Decision: ${state.decision}`)

  if (state.decision === "allowed") {
    showToast("Verification passed! You can check in.", "success")
  } else if (state.decision === "extra-proof") {
    showToast("Additional verification required", "warning")
  } else {
    showToast("Check-in blocked due to high risk", "error")
  }
}

// ==================== RISK SCORING ====================
function calculateRiskScore() {
  let risk = 0
  const reasons = []

  if (state.samples.length === 0) {
    return { risk: 100, reasons: ["No samples collected"] }
  }

  // Get worst and best accuracy
  const accuracies = state.samples.map((s) => s.accuracy)
  const worstAccuracy = Math.max(...accuracies)
  const bestAccuracy = Math.min(...accuracies)

  // 1. Accuracy penalty (use worst accuracy)
  if (worstAccuracy > 150) {
    risk += 40
    reasons.push(`Accuracy > 150m (+40)`)
  } else if (worstAccuracy > 80) {
    risk += 25
    reasons.push(`Accuracy > 80m (+25)`)
  } else if (worstAccuracy > 40) {
    risk += 10
    reasons.push(`Accuracy > 40m (+10)`)
  }

  // 2. Geofence penalty (use best sample = lowest accuracy)
  const bestSample = getBestSample()
  if (bestSample.distance > state.allowedRadius) {
    risk += 35
    reasons.push(`Outside geofence (+35)`)
  }

  // 3. Jump penalty (between consecutive samples)
  if (state.samples.length >= 2) {
    let maxSpeed = 0
    for (let i = 1; i < state.samples.length; i++) {
      const s1 = state.samples[i - 1]
      const s2 = state.samples[i]

      const dist = haversineDistance(s1.lat, s1.lng, s2.lat, s2.lng)
      const timeDiff = Math.abs(s2.timestamp - s1.timestamp) / 1000 // seconds

      if (timeDiff > 0) {
        const speed = dist / timeDiff // m/s
        maxSpeed = Math.max(maxSpeed, speed)
      }
    }

    if (maxSpeed > 60) {
      risk += 40
      reasons.push(`Speed > 60 m/s (+40)`)
    } else if (maxSpeed > 20) {
      risk += 20
      reasons.push(`Speed > 20 m/s (+20)`)
    }
  }

  // 4. Stability suspicion (all 3 samples same lat/lng with accuracy <= 30)
  if (state.samples.length >= 3) {
    const allSameLat = state.samples.every((s) => s.lat.toFixed(6) === state.samples[0].lat.toFixed(6))
    const allSameLng = state.samples.every((s) => s.lng.toFixed(6) === state.samples[0].lng.toFixed(6))
    const allLowAccuracy = state.samples.every((s) => s.accuracy <= 30)

    if (allSameLat && allSameLng && allLowAccuracy) {
      risk += 25
      reasons.push(`Suspiciously stable readings (+25)`)
    }
  }

  // 5. Network mismatch simulation
  if (state.simulatedNetwork === "different") {
    risk += 20
    reasons.push(`VPN/Different country detected (+20)`)
  }

  // Clamp risk to 0-100
  risk = Math.min(Math.max(risk, 0), 100)

  debugLog(`Risk breakdown: ${reasons.join(", ") || "No penalties"}`)

  return { risk, reasons }
}

// ==================== GET BEST SAMPLE ====================
function getBestSample() {
  if (state.samples.length === 0) return null
  return state.samples.reduce((best, current) => (current.accuracy < best.accuracy ? current : best))
}

// ==================== DECISION LOGIC ====================
function determineDecision(riskScore, isInsideGeofence, bestAccuracy) {
  if (riskScore <= 30 && isInsideGeofence && bestAccuracy <= 80) {
    return "allowed"
  } else if (riskScore <= 60) {
    return "extra-proof"
  } else {
    return "blocked"
  }
}

// ==================== HANDLE GEO ERROR ====================
function handleGeoError(error) {
  let message = ""
  let debugMessage = ""

  switch (error.code) {
    case error.PERMISSION_DENIED:
      message = "Location permission denied"
      debugMessage = `GeolocationPositionError.code = 1 (PERMISSION_DENIED): ${error.message}`
      break
    case error.POSITION_UNAVAILABLE:
      message = "Location information unavailable"
      debugMessage = `GeolocationPositionError.code = 2 (POSITION_UNAVAILABLE): ${error.message}`
      break
    case error.TIMEOUT:
      message = "Location request timed out"
      debugMessage = `GeolocationPositionError.code = 3 (TIMEOUT): ${error.message}`
      break
    default:
      message = "Unknown location error"
      debugMessage = `GeolocationPositionError.code = ${error.code}: ${error.message}`
  }

  showToast(message, "error")
  debugLog(`ERROR: ${debugMessage}`, true)

  // Set risk to 100 and block on permission/position errors
  if (error.code === error.PERMISSION_DENIED || error.code === error.POSITION_UNAVAILABLE) {
    state.riskScore = 100
    state.decision = "blocked"
    updateRiskDisplay()
    updateDecisionDisplay()
  }
}

// ==================== UI UPDATE FUNCTIONS ====================
function updateCurrentReadingDisplay() {
  if (!state.currentReading) {
    elements.currentReading.innerHTML = `
            <span class="text-gray-500">No location data. Click "Get Location" to start.</span>
        `
    return
  }

  const r = state.currentReading
  const distance = haversineDistance(r.lat, r.lng, state.companyLat, state.companyLng)
  const isInside = distance <= state.allowedRadius
  const timestamp = new Date(r.timestamp).toLocaleTimeString()

  elements.currentReading.innerHTML = `
        <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
            <div>
                <span class="text-gray-500">Latitude:</span>
                <span class="font-medium ml-1">${r.lat.toFixed(6)}</span>
            </div>
            <div>
                <span class="text-gray-500">Longitude:</span>
                <span class="font-medium ml-1">${r.lng.toFixed(6)}</span>
            </div>
            <div>
                <span class="text-gray-500">Accuracy:</span>
                <span class="font-medium ml-1">${r.accuracy.toFixed(1)} m</span>
            </div>
            <div>
                <span class="text-gray-500">Time:</span>
                <span class="font-medium ml-1">${timestamp}</span>
            </div>
            <div>
                <span class="text-gray-500">Distance:</span>
                <span class="font-medium ml-1">${distance.toFixed(1)} m</span>
            </div>
            <div>
                <span class="text-gray-500">Status:</span>
                <span class="font-medium ml-1 ${isInside ? "text-green-600" : "text-red-600"}">
                    ${isInside ? "Inside" : "Outside"}
                </span>
            </div>
        </div>
    `
}

function updateSamplesTable() {
  if (state.samples.length === 0) {
    elements.samplesTableBody.innerHTML = `
            <tr class="text-gray-400">
                <td colspan="6" class="py-4 text-center">No samples collected yet</td>
            </tr>
        `
    return
  }

  elements.samplesTableBody.innerHTML = state.samples
    .map((s, i) => {
      const timestamp = new Date(s.timestamp).toLocaleTimeString()
      return `
            <tr class="border-b border-gray-200">
                <td class="py-2 px-2 font-medium">${i + 1}</td>
                <td class="py-2 px-2">${s.lat.toFixed(6)}</td>
                <td class="py-2 px-2">${s.lng.toFixed(6)}</td>
                <td class="py-2 px-2">${s.accuracy.toFixed(1)}</td>
                <td class="py-2 px-2">${timestamp}</td>
                <td class="py-2 px-2">${s.distance.toFixed(1)}</td>
            </tr>
        `
    })
    .join("")
}

function updateRiskDisplay() {
  if (state.riskScore === null) {
    elements.riskScoreValue.textContent = "--"
    elements.riskScoreValue.className = "text-4xl font-bold text-gray-400"
    elements.riskBadge.textContent = "N/A"
    elements.riskBadge.className = "px-3 py-1 rounded-full text-sm font-medium bg-gray-200 text-gray-600"
    return
  }

  elements.riskScoreValue.textContent = state.riskScore

  let badgeText, badgeClass, scoreClass

  if (state.riskScore <= 30) {
    badgeText = "Low"
    badgeClass = "bg-green-100 text-green-800"
    scoreClass = "text-green-600"
  } else if (state.riskScore <= 60) {
    badgeText = "Medium"
    badgeClass = "bg-yellow-100 text-yellow-800"
    scoreClass = "text-yellow-600"
  } else {
    badgeText = "High"
    badgeClass = "bg-red-100 text-red-800"
    scoreClass = "text-red-600"
  }

  elements.riskScoreValue.className = `text-4xl font-bold ${scoreClass}`
  elements.riskBadge.textContent = badgeText
  elements.riskBadge.className = `px-3 py-1 rounded-full text-sm font-medium ${badgeClass}`
}

function updateDecisionDisplay() {
  if (!state.decision) {
    elements.decisionContent.innerHTML = `
            <span class="text-gray-500">Complete verification to see decision</span>
        `
    elements.decisionBanner.className = "border rounded-lg p-4 bg-gray-50"
    return
  }

  let content, bannerClass

  switch (state.decision) {
    case "allowed":
      content = `
                <div class="flex items-center gap-2">
                    <span class="text-2xl">✓</span>
                    <span class="font-semibold text-green-800">Check-in Allowed</span>
                </div>
            `
      bannerClass = "border rounded-lg p-4 bg-green-50 border-green-200"
      break
    case "extra-proof":
      content = `
                <div>
                    <div class="flex items-center gap-2 mb-1">
                        <span class="text-2xl">⚠</span>
                        <span class="font-semibold text-yellow-800">Require Extra Proof</span>
                    </div>
                    <p class="text-yellow-700 text-sm">Show office QR / supervisor approval</p>
                </div>
            `
      bannerClass = "border rounded-lg p-4 bg-yellow-50 border-yellow-200"
      break
    case "blocked":
      content = `
                <div class="flex items-center gap-2">
                    <span class="text-2xl">✕</span>
                    <span class="font-semibold text-red-800">Check-in Blocked</span>
                </div>
            `
      bannerClass = "border rounded-lg p-4 bg-red-50 border-red-200"
      break
  }

  elements.decisionContent.innerHTML = content
  elements.decisionBanner.className = bannerClass
}

// ==================== CHECK-IN ====================
function checkIn() {
  if (state.decision !== "allowed") {
    showToast("Check-in not allowed", "error")
    return
  }

  const bestSample = getBestSample()
  if (!bestSample) {
    showToast("No valid sample available", "error")
    return
  }

  const record = {
    datetime: new Date().toISOString(),
    lat: bestSample.lat,
    lng: bestSample.lng,
    accuracy: bestSample.accuracy,
    distance: bestSample.distance,
    risk: state.riskScore,
    decision: state.decision,
    simulatedNetwork: state.simulatedNetwork,
  }

  // Load existing check-ins
  const checkIns = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]")
  checkIns.push(record)
  localStorage.setItem(STORAGE_KEY, JSON.stringify(checkIns))

  showToast("Check-in successful!", "success")
  debugLog(`Check-in recorded at ${record.datetime}`)

  // Disable check-in button after successful check-in
  elements.btnCheckIn.disabled = true

  // Refresh check-ins list
  loadCheckIns()
}

// ==================== LOAD CHECK-INS ====================
function loadCheckIns() {
  const checkIns = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]")

  // Filter to today only
  const today = new Date().toDateString()
  const todayCheckIns = checkIns.filter((c) => new Date(c.datetime).toDateString() === today)

  if (todayCheckIns.length === 0) {
    elements.checkInsList.innerHTML = `
            <div class="text-gray-400">No check-ins today</div>
        `
    return
  }

  elements.checkInsList.innerHTML = todayCheckIns
    .map((c) => {
      const time = new Date(c.datetime).toLocaleTimeString()
      const networkLabel = c.simulatedNetwork === "different" ? "🌐 VPN" : "🏠 Local"

      return `
            <div class="flex justify-between items-center p-2 bg-white rounded border">
                <div>
                    <span class="font-medium">${time}</span>
                    <span class="text-gray-500 ml-2">${c.lat.toFixed(4)}, ${c.lng.toFixed(4)}</span>
                </div>
                <div class="flex items-center gap-2 text-xs">
                    <span class="px-2 py-0.5 bg-gray-100 rounded">${c.distance.toFixed(0)}m</span>
                    <span class="px-2 py-0.5 bg-green-100 text-green-800 rounded">Risk: ${c.risk}</span>
                    <span class="px-2 py-0.5 bg-blue-100 text-blue-800 rounded">${networkLabel}</span>
                </div>
            </div>
        `
    })
    .join("")
}

// ==================== CLEAR HISTORY ====================
function clearHistory() {
  localStorage.removeItem(STORAGE_KEY)
  loadCheckIns()
  showToast("History cleared", "success")
  debugLog("Check-in history cleared")
}

// ==================== RESET ====================
function resetState() {
  // Stop any ongoing verification
  if (state.watchId !== null) {
    navigator.geolocation.clearWatch(state.watchId)
    state.watchId = null
  }
  if (state.verificationTimeout) {
    clearTimeout(state.verificationTimeout)
    state.verificationTimeout = null
  }

  state.currentReading = null
  state.samples = []
  state.riskScore = null
  state.decision = null
  state.isVerifying = false

  // Reset UI
  elements.btnStartVerification.disabled = false
  elements.btnStartVerification.textContent = "Start Verification (3 samples / 12 sec)"
  elements.btnCheckIn.disabled = true

  updateCurrentReadingDisplay()
  updateSamplesTable()
  updateRiskDisplay()
  updateDecisionDisplay()

  showToast("Reset complete", "success")
  debugLog("State reset")
}

// ==================== DEBUG PANEL TOGGLE ====================
function toggleDebugPanel() {
  const isHidden = elements.debugContent.classList.contains("hidden")
  elements.debugContent.classList.toggle("hidden")
  elements.debugToggleIcon.textContent = isHidden ? "▲" : "▼"
}

// ==================== EVENT LISTENERS ====================
elements.btnGetLocation.addEventListener("click", getLocation)
elements.btnStartVerification.addEventListener("click", startVerification)
elements.btnCheckIn.addEventListener("click", checkIn)
elements.btnReset.addEventListener("click", resetState)
elements.btnClearHistory.addEventListener("click", clearHistory)
elements.btnToggleDebug.addEventListener("click", toggleDebugPanel)

// Update state from inputs (using input event for immediate sync)
elements.companyLat.addEventListener("input", (e) => {
  state.companyLat = parseFloat(e.target.value) || DEFAULTS.COMPANY_LAT
})
elements.companyLng.addEventListener("input", (e) => {
  state.companyLng = parseFloat(e.target.value) || DEFAULTS.COMPANY_LNG
})
elements.allowedRadius.addEventListener("input", (e) => {
  state.allowedRadius = parseFloat(e.target.value) || DEFAULTS.ALLOWED_RADIUS
})
elements.simulatedNetwork.addEventListener("change", (e) => {
  state.simulatedNetwork = e.target.value
})

// ==================== INITIALIZE ====================
function init() {
  // Set input values from defaults
  elements.companyLat.value = DEFAULTS.COMPANY_LAT
  elements.companyLng.value = DEFAULTS.COMPANY_LNG
  elements.allowedRadius.value = DEFAULTS.ALLOWED_RADIUS

  // Sync state from inputs
  syncStateFromInputs()

  loadCheckIns()
  debugLog("Application initialized")
}

init()

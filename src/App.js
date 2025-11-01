import React, { useState } from 'react';
import { Plus, Trash2, AlertCircle } from 'lucide-react';

export default function DialogAssessment() {
  const [algorithm, setAlgorithm] = useState('Моделирующий алгоритм 1');

  // -- Параметры простого интерфейса (алгоритм 1) --
  const [errorProb, setErrorProb] = useState('0.1');
  const [sampleSize, setSampleSize] = useState('1000');
  const [scenarios, setScenarios] = useState([
    { id: 1, sequence: [1, 2, 3, 4, 5], probability: '0.5' },
    { id: 2, sequence: [1, 3, 5, 7, 9], probability: '0.5' }
  ]);
  const [peaks, setPeaks] = useState([]);

  // -- Новые параметры для Алгоритма 2 (порт C#) --
  const [simTime, setSimTime] = useState('10000'); // SIMULATION_TIME
  const [lambda, setLambda] = useState('0.05'); // LAMBDA
  const [routeCount, setRouteCount] = useState('6'); // ROUTE_COUNT (max 10)
  const [probOperatorError, setProbOperatorError] = useState('0.05'); // PROB_OPERATOR_ERROR
  const [meanErrorPenalty, setMeanErrorPenalty] = useState('2.0'); // MEAN_ERROR_PENALTY
  const [mtbf, setMtbf] = useState('5000.0'); // MTBF
  const [meanRepair, setMeanRepair] = useState('120.0'); // MEAN_REPAIR
  const [r1, setR1] = useState('2.0'); // R1
  const [r2, setR2] = useState('10.0'); // R2
  const [randomSeed, setRandomSeed] = useState('42'); // RANDOM_SEED

  const [results, setResults] = useState(null);
  const [results1, setResults1] = useState(null); // results for algo1
  const [csvUrl, setCsvUrl] = useState(null);

  const addScenario = () => {
    const newId = Math.max(...scenarios.map(s => s.id), 0) + 1;
    setScenarios([...scenarios, { id: newId, sequence: [1], probability: '0.5' }]);
  };

  const removeScenario = (id) => {
    if (scenarios.length > 1) {
      setScenarios(scenarios.filter(s => s.id !== id));
    }
  };

  const addPeak = () => {
    if (peaks.length >= 10) {
      alert('Максимальное количество вершин: 10');
      return;
    }
    const newNumber = peaks.length + 1;
    setPeaks([...peaks, {
      number: newNumber,
      type: 'Константа',
      value: '1',
      min: '1',
      max: '10'
    }]);
  };

  const removePeak = (number) => {
    const newPeaks = peaks
      .filter(p => p.number !== number)
      .map((p, index) => ({ ...p, number: index + 1 }));
    setPeaks(newPeaks);
    
    // Обновляем сценарии, удаляя или корректируя несуществующие вершины
    setScenarios(scenarios.map(s => ({
      ...s,
      sequence: s.sequence
        .map(peakNum => {
          if (peakNum === number) return null;
          if (peakNum > number) return peakNum - 1;
          return peakNum;
        })
        .filter(p => p !== null && p <= newPeaks.length)
    })).filter(s => s.sequence.length > 0));
  };

  const updateScenarioSequence = (id, index, value) => {
    const numValue = parseInt(value) || 1;
    setScenarios(scenarios.map(s => {
      if (s.id === id) {
        const newSeq = [...s.sequence];
        newSeq[index] = numValue;
        return { ...s, sequence: newSeq };
      }
      return s;
    }));
  };

  const addPeakToScenario = (id) => {
    setScenarios(scenarios.map(s => {
      if (s.id === id) {
        return { ...s, sequence: [...s.sequence, 1] };
      }
      return s;
    }));
  };

  const removePeakFromScenario = (scenarioId, index) => {
    setScenarios(scenarios.map(s => {
      if (s.id === scenarioId && s.sequence.length > 1) {
        const newSeq = s.sequence.filter((_, i) => i !== index);
        return { ...s, sequence: newSeq };
      }
      return s;
    }));
  };

  const updateScenarioProbability = (id, value) => {
    setScenarios(scenarios.map(s => 
      s.id === id ? { ...s, probability: value } : s
    ));
  };

  const updatePeakType = (number, type) => {
    setPeaks(peaks.map(p => 
      p.number === number ? { ...p, type } : p
    ));
  };

  const updatePeakValue = (number, field, value) => {
    setPeaks(peaks.map(p => 
      p.number === number ? { ...p, [field]: value } : p
    ));
  };

  const isPeakValid = (peakNumber) => {
    return peakNumber >= 1 && peakNumber <= peaks.length;
  };

  const getInvalidPeaks = (sequence) => {
    return sequence.filter(p => !isPeakValid(p));
  };

  const totalProb = scenarios.reduce((sum, s) => sum + parseFloat(s.probability || 0), 0);

  // -- RNG с seed (mulberry32) чтобы поведение близко к детерминированному --
  function mulberry32(a) {
    return function() {
      let t = a += 0x6D2B79F5;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
  }

  // Экспоненциальные выборки
  function expMean(rngFunc, mean) {
    if (mean <= 0) return 0.0;
    let u = rngFunc();
    while (u <= Number.EPSILON) u = rngFunc();
    return -mean * Math.log(u);
  }
  function expInterarrival(rngFunc, lambda) {
    if (lambda <= 0) return Infinity;
    let u = rngFunc();
    while (u <= Number.EPSILON) u = rngFunc();
    return -Math.log(u) / lambda;
  }
  function approxEq(a, b, eps = 1e-9) { return Math.abs(a - b) <= eps; }

  // ------------------ Новая реализация для алгоритма 1 (порт C# -> JS) ------------------
  function runAlgorithm1(params) {
    const { N, scenariosParam, peaksParam, ERROR_PROB, SEED } = params;
    const rng = mulberry32(Math.floor(SEED) >>> 0);

    // Build nodes dictionary from peaks (1-based indexes)
    const nodes = {};
    if (peaksParam.length > 0) {
      peaksParam.forEach(p => {
        const t = p.type === 'Константа' ? parseFloat(p.value || 1) : ((parseFloat(p.min || 1) + parseFloat(p.max || 1)) / 2);
        nodes[p.number] = { TransitionTime: t, ErrorProbability: parseFloat(ERROR_PROB) || 0 };
      });
    } else {
      // default nodes 1..10 with time = 1.0
      for (let i = 1; i <= 10; i++) nodes[i] = { TransitionTime: 1.0, ErrorProbability: parseFloat(ERROR_PROB) || 0 };
    }

    // Prepare scenarios and cumulative chance ranges (0..100)
    const scenObjs = scenariosParam.map(s => ({
      number: s.id,
      sequence: s.sequence.slice(),
      chance: (parseFloat(s.probability || 0) * 100)
    }));
    // build cumulative ranges
    const ranges = [];
    let acc = 0;
    for (let sc of scenObjs) {
      const from = acc;
      const to = acc + sc.chance;
      ranges.push({ number: sc.number, from, to, sequence: sc.sequence });
      acc = to;
    }

    const times = []; // total time per run
    const steps = []; // steps per run
    const perScenario = {}; // stats per scenario id
    scenObjs.forEach(s => { perScenario[s.number] = { runs: 0, totalTime: 0, totalSteps: 0 }; });

    for (let i = 0; i < N; i++) {
      // pick scenario
      const rpick = rng() * 100;
      const chosen = ranges.find(r => rpick >= r.from && rpick < r.to) || null;
      if (!chosen) {
        // if not found (due to rounding), pick last if any
        if (ranges.length === 0) { times.push(0); steps.push(0); continue; }
        chosen = ranges[ranges.length - 1];
      }

      let totalTime = 0;
      let stepCount = 0;

      // iterate nodes in scenario sequence, retry on error (same node) until success
      for (let j = 0; j < chosen.sequence.length;) {
        const nodeNumber = chosen.sequence[j];
        const node = nodes[nodeNumber];
        if (!node) {
          // missing node -> treat as failure for this run
          break;
        }
        stepCount++;
        totalTime += node.TransitionTime;

        const chance = rng(); // [0,1)
        if (chance > node.ErrorProbability) {
          // success, proceed
          j++;
        } else {
          // error -> repeat same node (do not increment j)
        }
      }

      times.push(totalTime);
      steps.push(stepCount);

      perScenario[chosen.number].runs++;
      perScenario[chosen.number].totalTime += totalTime;
      perScenario[chosen.number].totalSteps += stepCount;
    }

    // basic stats
    const sum = times.reduce((a,b)=>a+b,0);
    const mean = times.length ? sum / times.length : 0;
    const variance = times.length ? times.reduce((a,b)=>a + Math.pow(b-mean,2),0)/times.length : 0;

    // histogram bins (default 20)
    const binsCount = 20;
    const min = Math.min(...times);
    const max = Math.max(...times);
    const binWidth = (max - min) / binsCount || 1;
    const bins = new Array(binsCount).fill(0);
    times.forEach(t => {
      const idx = Math.min(binsCount - 1, Math.floor((t - min) / binWidth));
      bins[idx] = (bins[idx] || 0) + 1;
    });
    const histogram = {
      bins,
      min,
      max,
      binWidth
    };

    return { times, steps, mean, variance, perScenario, histogram };
  }
  // ---------------------------------------------------------------------------------------

  // Порт C# модели на JS. Возвращает объект результатов и CSV строку
  function runAlgorithm2(params) {
    const {
      SIMULATION_TIME, LAMBDA, ROUTE_COUNT, ROUTE_MEAN_SERVICE,
      PROB_OPERATOR_ERROR, MEAN_ERROR_PENALTY, MTBF, MEAN_REPAIR,
      R1, R2, RANDOM_SEED
    } = params;

    const rngf = mulberry32(Math.floor(RANDOM_SEED) >>> 0);

    let clock = 0.0;
    let nextArrival = clock + expInterarrival(rngf, LAMBDA);
    let nextServiceComplete = Infinity;
    let nextFailure = clock + expMean(rngf, MTBF);
    let nextRepair = Infinity;

    let queue = [];
    let inService = null;
    let isWorking = true;

    let processedCount = 0;
    let cancelledCount = 0;
    let totalDelayTime = 0.0;
    let totalWaitingTime = 0.0;
    let totalServiceTime = 0.0;
    let totalDowntime = 0.0;
    let areaQueue = 0.0;
    let lastEventTime = 0.0;
    let completedRequests = [];

    while (clock < SIMULATION_TIME) {
      const tNext = Math.min(Math.min(nextArrival, nextServiceComplete), Math.min(nextFailure, nextRepair));
      if (!isFinite(tNext)) break;

      const dt = tNext - clock;
      areaQueue += queue.length * dt;
      if (!isWorking && inService === null) totalDowntime += dt;

      clock = tNext;

      if (approxEq(clock, nextArrival)) {
        // Arrival
        const r = {
          Id: `${Math.random().toString(36).substr(2,9)}_${Date.now()}`,
          ArrivalTime: clock,
          RouteIndex: Math.floor(rngf() * ROUTE_COUNT)
        };
        queue.push(r);
        if (isWorking && inService === null) {
          // start
          inService = queue.shift();
          inService.StartServiceTime = clock;
          const mean = ROUTE_MEAN_SERVICE[inService.RouteIndex] || 1.0;
          let serviceTime = expMean(rngf, mean);
          if (rngf() < PROB_OPERATOR_ERROR) {
            const penalty = expMean(rngf, MEAN_ERROR_PENALTY);
            serviceTime += penalty;
            inService.ErrorOccurred = true;
          } else {
            inService.ErrorOccurred = false;
          }
          inService.ServiceTime = serviceTime;
          nextServiceComplete = clock + inService.ServiceTime;
        }
        nextArrival = clock + expInterarrival(rngf, LAMBDA);
        if (clock + 1e-12 > SIMULATION_TIME) nextArrival = Infinity;
      }
      else if (approxEq(clock, nextServiceComplete)) {
        // service complete
        if (inService === null) {
          nextServiceComplete = Infinity;
        } else {
          if (isWorking) {
            inService.EndServiceTime = clock;
            processedCount++;
            const waiting = inService.StartServiceTime - inService.ArrivalTime;
            totalWaitingTime += waiting;
            totalServiceTime += inService.ServiceTime;
            totalDelayTime += waiting;
            completedRequests.push(inService);
          } else {
            cancelledCount++;
          }
          inService = null;
          nextServiceComplete = Infinity;
          if (isWorking && queue.length > 0) {
            inService = queue.shift();
            inService.StartServiceTime = clock;
            const mean = ROUTE_MEAN_SERVICE[inService.RouteIndex] || 1.0;
            let serviceTime = expMean(rngf, mean);
            if (rngf() < PROB_OPERATOR_ERROR) {
              const penalty = expMean(rngf, MEAN_ERROR_PENALTY);
              serviceTime += penalty;
              inService.ErrorOccurred = true;
            } else {
              inService.ErrorOccurred = false;
            }
            inService.ServiceTime = serviceTime;
            nextServiceComplete = clock + inService.ServiceTime;
          }
        }
      }
      else if (approxEq(clock, nextFailure)) {
        // failure
        cancelledCount += queue.length;
        queue = [];
        if (inService !== null) {
          cancelledCount++;
          inService = null;
          nextServiceComplete = Infinity;
        }
        isWorking = false;
        nextRepair = clock + expMean(rngf, MEAN_REPAIR);
        nextFailure = Infinity;
      }
      else if (approxEq(clock, nextRepair)) {
        // repair complete
        isWorking = true;
        inService = null;
        nextServiceComplete = Infinity;
        nextFailure = clock + expMean(rngf, MTBF);
        if (queue.length > 0 && inService === null) {
          inService = queue.shift();
          inService.StartServiceTime = clock;
          const mean = ROUTE_MEAN_SERVICE[inService.RouteIndex] || 1.0;
          let serviceTime = expMean(rngf, mean);
          if (rngf() < PROB_OPERATOR_ERROR) {
            const penalty = expMean(rngf, MEAN_ERROR_PENALTY);
            serviceTime += penalty;
            inService.ErrorOccurred = true;
          } else {
            inService.ErrorOccurred = false;
          }
          inService.ServiceTime = serviceTime;
          nextServiceComplete = clock + inService.ServiceTime;
        }
        nextRepair = Infinity;
      } else {
        break;
      }

      lastEventTime = clock;
    }

    // prepare CSV
    let csv = "Id,Arrival,StartService,EndService,RouteIndex,ServiceTime,ErrorOccurred\n";
    completedRequests.forEach(r => {
      csv += `${r.Id},${r.ArrivalTime.toFixed(4)},${(r.StartServiceTime||0).toFixed(4)},${(r.EndServiceTime||0).toFixed(4)},${r.RouteIndex},${(r.ServiceTime||0).toFixed(4)},${!!r.ErrorOccurred}\n`;
    });

    const lossFromDelay = R1 * totalDelayTime;
    const lossFromDowntime = R2 * totalDowntime;
    const totalLoss = lossFromDelay + lossFromDowntime;
    const denom = (R1 + R2) * SIMULATION_TIME;
    const efficiency = denom > 0 ? Math.max(0.0, 1.0 - totalLoss / denom) : 1.0;

    return {
      processedCount, cancelledCount, totalWaitingTime, totalServiceTime,
      totalDelayTime, totalDowntime, areaQueue, avgQueue: areaQueue / SIMULATION_TIME,
      lossFromDelay, lossFromDowntime, totalLoss, efficiency, csv
    };
  }

  const handleSubmit = () => {
    if (algorithm === 'Моделирующий алгоритм 1') {
      // Проверка валидности вершин в сценариях
      const invalidScenarios = scenarios.filter(s => 
        getInvalidPeaks(s.sequence).length > 0
      );
      
      if (invalidScenarios.length > 0) {
        alert('В некоторых сценариях указаны несуществующие вершины. Пожалуйста, исправьте.');
        return;
      }

      if (Math.abs(totalProb - 1) > 0.001) {
        alert('Сумма вероятностей должна быть равна 1.000');
        return;
      }

      // Запуск алгоритма 1
      const N = parseInt(sampleSize) || 1000;
      const seed = parseInt(randomSeed) || 42;
      const res1 = runAlgorithm1({
        N,
        scenariosParam: scenarios,
        peaksParam: peaks,
        ERROR_PROB: parseFloat(errorProb) || 0,
        SEED: seed
      });
      setResults1(res1);
      setResults(null); // clear algo2 results
      return;
    }

    // Алгоритм 2: подготовка параметров и запуск симуляции
    const ROUTE_COUNT = Math.max(1, Math.min(10, parseInt(routeCount) || 1));
    // Составляем ROUTE_MEAN_SERVICE из peaks. Если нет пиков - используем равномерные 2..6 как в C#
    let ROUTE_MEAN_SERVICE = new Array(ROUTE_COUNT).fill(2.0).map((v, i) => 2.0 + i * 0.8);
    if (peaks.length > 0) {
      // если пиков больше или равно ROUTE_COUNT, берем первые ROUTE_COUNT из peaks, иначе дополняем
      const use = peaks.slice(0, ROUTE_COUNT);
      ROUTE_MEAN_SERVICE = ROUTE_COUNT > use.length
        ? use.map(p => p.type === 'Константа' ? parseFloat(p.value || 1) : ((parseFloat(p.min||1)+parseFloat(p.max||1))/2))
            .concat(new Array(ROUTE_COUNT - use.length).fill(0).map((_,i)=>2.0 + (use.length+i)*0.8))
        : use.map(p => p.type === 'Константа' ? parseFloat(p.value || 1) : ((parseFloat(p.min||1)+parseFloat(p.max||1))/2));
    }

    const params = {
      SIMULATION_TIME: parseFloat(simTime) || 10000.0,
      LAMBDA: parseFloat(lambda) || 0.05,
      ROUTE_COUNT,
      ROUTE_MEAN_SERVICE,
      PROB_OPERATOR_ERROR: parseFloat(probOperatorError) || 0.05,
      MEAN_ERROR_PENALTY: parseFloat(meanErrorPenalty) || 2.0,
      MTBF: parseFloat(mtbf) || 5000.0,
      MEAN_REPAIR: parseFloat(meanRepair) || 120.0,
      R1: parseFloat(r1) || 2.0,
      R2: parseFloat(r2) || 10.0,
      RANDOM_SEED: parseInt(randomSeed) || 42
    };

    const res = runAlgorithm2(params);
    setResults({ params, res });
    setResults1(null); // clear algo1 results

    // prepare csv download
    const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8;' });
    if (csvUrl) URL.revokeObjectURL(csvUrl);
    const url = URL.createObjectURL(blob);
    setCsvUrl(url);
  };

  // helper to render simple svg histogram
  function Histogram({ histogram }) {
    if (!histogram) return null;
    const { bins, min, binWidth } = histogram;
    const maxCount = Math.max(...bins, 1);
    const width = 600;
    const height = 160;
    const barWidth = width / bins.length;
    return (
      <svg width={width} height={height} className="border">
        {bins.map((count, i) => {
          const h = (count / maxCount) * (height - 20);
          const x = i * barWidth;
          const y = height - h;
          const label = (min + i * binWidth).toFixed(2);
          return (
            <g key={i}>
              <rect x={x} y={y} width={Math.max(1, barWidth - 2)} height={h} fill="#3b82f6" />
              {i % Math.ceil(bins.length / 10) === 0 && (
                <text x={x + 2} y={height - 2} fontSize="10" fill="#374151">{label}</text>
              )}
            </g>
          );
        })}
      </svg>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-5xl mx-auto bg-white rounded-lg shadow-sm p-6">
        <h1 className="text-2xl font-bold text-gray-800 mb-6">
          Оценка временных характеристик диалога
        </h1>

        {/* Выбор алгоритма */}
        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Выбор алгоритма:
          </label>
          <select
            value={algorithm}
            onChange={(e) => setAlgorithm(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option>Моделирующий алгоритм 1</option>
            <option>Моделирующий алгоритм 2</option>
          </select>
        </div>

        {/* Параметры для алгоритма 1 — скрываем при выборе алгоритма 2 */}
        {algorithm === 'Моделирующий алгоритм 1' && (
          <>
            <div className="grid grid-cols-2 gap-6 mb-8">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Вероятность ошибки (p):
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={errorProb}
                  onChange={(e) => setErrorProb(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Объем выборки:
                </label>
                <input
                  type="number"
                  value={sampleSize}
                  onChange={(e) => setSampleSize(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            {/* Сценарии и вершины (алг.1) */}
            <div className="mb-8">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold text-gray-800">Сценарии (подтемы диалога)</h2>
                <button onClick={addScenario} className="flex items-center gap-2 px-4 py-2 bg-blue-500 text-white rounded-md hover:bg-blue-600">
                  <Plus size={18} /> Добавить сценарий
                </button>
              </div>
              {scenarios.map((scenario, idx) => {
                const invalidPeaks = getInvalidPeaks(scenario.sequence);
                const hasInvalidPeaks = invalidPeaks.length > 0;
                return (
                  <div key={scenario.id} className="mb-6 p-4 border border-gray-200 rounded-lg">
                    <div className="flex justify-between items-center mb-3">
                      <h3 className="font-medium text-gray-700">Сценарий {idx + 1}</h3>
                      {scenarios.length > 1 && (
                        <button onClick={() => removeScenario(scenario.id)} className="text-red-500 hover:text-red-700">
                          <Trash2 size={18} />
                        </button>
                      )}
                    </div>
                    <div className="mb-3">
                      <label className="block text-sm font-medium text-gray-600 mb-2">Последовательность вершин:</label>
                      <div className="flex flex-wrap gap-2 items-center">
                        {scenario.sequence.map((peak, peakIdx) => {
                          const isInvalid = !isPeakValid(peak);
                          return (
                            <div key={peakIdx} className="flex items-center gap-2">
                              <input
                                type="number"
                                min="1"
                                max={peaks.length}
                                value={peak}
                                onChange={(e) => updateScenarioSequence(scenario.id, peakIdx, e.target.value)}
                                className={`w-16 px-2 py-1 border rounded text-center focus:outline-none focus:ring-2 ${
                                  isInvalid ? 'border-red-500 bg-red-50 focus:ring-red-500' : 'border-gray-300 focus:ring-blue-500'
                                }`}
                              />
                              {scenario.sequence.length > 1 && (
                                <button onClick={() => removePeakFromScenario(scenario.id, peakIdx)} className="text-red-400 hover:text-red-600">
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>
                          );
                        })}
                        <button onClick={() => addPeakToScenario(scenario.id)} className="px-3 py-1 bg-green-500 text-white text-sm rounded hover:bg-green-600">
                          + Вершина
                        </button>
                      </div>
                      {hasInvalidPeaks && (
                        <div className="flex items-center gap-2 mt-2 text-red-600 text-sm">
                          <AlertCircle size={16} />
                          <span>Несуществующие вершины: {invalidPeaks.join(', ')}. Доступны вершины от 1 до {peaks.length}.</span>
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-600 mb-2">Вероятность (P{idx + 1}):</label>
                      <input type="number" step="0.01" min="0" max="1" value={scenario.probability} onChange={(e) => updateScenarioProbability(scenario.id, e.target.value)} className="w-32 px-3 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500" />
                    </div>
                  </div>
                );
              })}
              <div className="text-sm text-gray-600 mt-2">
                Сумма вероятностей: {totalProb.toFixed(3)}
                {Math.abs(totalProb - 1) > 0.001 && (<span className="ml-2 text-orange-600 font-medium">(должна быть равна 1.000)</span>)}
              </div>
            </div>

            <div className="mb-8">
              <div className="flex justify-between items-center mb-4">
                <h2 className="text-lg font-semibold text-gray-800">Временные характеристики вершин</h2>
                <button onClick={addPeak} disabled={peaks.length >= 10} className={`flex items-center gap-2 px-4 py-2 rounded-md transition-colors ${peaks.length >= 10 ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-blue-500 text-white hover:bg-blue-600'}`}>
                  <Plus size={18} /> Создать вершину ({peaks.length}/10)
                </button>
              </div>

              {peaks.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse">
                    <thead>
                      <tr className="bg-gray-100">
                        <th className="border border-gray-300 px-4 py-2 text-left text-sm font-medium text-gray-700">Вершина</th>
                        <th className="border border-gray-300 px-4 py-2 text-left text-sm font-medium text-gray-700">Тип</th>
                        <th className="border border-gray-300 px-4 py-2 text-left text-sm font-medium text-gray-700">Параметры</th>
                        <th className="border border-gray-300 px-4 py-2 text-center text-sm font-medium text-gray-700 w-20">Действия</th>
                      </tr>
                    </thead>
                    <tbody>
                      {peaks.map((peak) => (
                        <tr key={peak.number} className="hover:bg-gray-50">
                          <td className="border border-gray-300 px-4 py-2 text-center font-medium">#{peak.number}</td>
                          <td className="border border-gray-300 px-4 py-2">
                            <select value={peak.type} onChange={(e) => updatePeakType(peak.number, e.target.value)} className="w-full px-2 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500">
                              <option>Константа</option>
                              <option>Диапазон</option>
                            </select>
                          </td>
                          <td className="border border-gray-300 px-4 py-2">
                            {peak.type === 'Константа' ? (
                              <input type="number" step="0.01" value={peak.value} onChange={(e) => updatePeakValue(peak.number, 'value', e.target.value)} placeholder="Значение" className="w-full px-2 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500" />
                            ) : (
                              <div className="flex gap-2 items-center">
                                <input type="number" step="0.01" value={peak.min} onChange={(e) => updatePeakValue(peak.number, 'min', e.target.value)} placeholder="Мин" className="w-full px-2 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500" />
                                <span className="text-gray-500">—</span>
                                <input type="number" step="0.01" value={peak.max} onChange={(e) => updatePeakValue(peak.number, 'max', e.target.value)} placeholder="Макс" className="w-full px-2 py-1 border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500" />
                              </div>
                            )}
                          </td>
                          <td className="border border-gray-300 px-4 py-2 text-center">
                            <button onClick={() => removePeak(peak.number)} className="text-red-500 hover:text-red-700"><Trash2 size={18} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-gray-500">Нет созданных вершин. Нажмите "Создать вершину" для добавления.</div>
              )}
            </div>
          </>
        )}

        {/* Параметры для алгоритма 2 */}
        {algorithm === 'Моделирующий алгоритм 2' && (
          <div className="mb-8">
            <h2 className="text-lg font-semibold text-gray-800 mb-4">Параметры моделирования (алгоритм 2)</h2>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm text-gray-700">Время моделирования (сек)</label>
                <input value={simTime} onChange={(e)=>setSimTime(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Интенсивность потока λ</label>
                <input value={lambda} onChange={(e)=>setLambda(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Число маршрутов (1-10)</label>
                <input value={routeCount} onChange={(e)=>setRouteCount(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Вероятность ошибки оператора</label>
                <input value={probOperatorError} onChange={(e)=>setProbOperatorError(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Средняя штрафная задержка (сек)</label>
                <input value={meanErrorPenalty} onChange={(e)=>setMeanErrorPenalty(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">MTBF (сек)</label>
                <input value={mtbf} onChange={(e)=>setMtbf(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Среднее время ремонта (сек)</label>
                <input value={meanRepair} onChange={(e)=>setMeanRepair(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">R1 (потери/сек при задержке)</label>
                <input value={r1} onChange={(e)=>setR1(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">R2 (потери/сек при простое)</label>
                <input value={r2} onChange={(e)=>setR2(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
              <div>
                <label className="block text-sm text-gray-700">Seed RNG (целое)</label>
                <input value={randomSeed} onChange={(e)=>setRandomSeed(e.target.value)} className="w-full px-3 py-2 border rounded" />
              </div>
            </div>
            <div className="mt-4 text-sm text-gray-600">ROUTE_MEAN_SERVICE будет взят из таблицы вершин (если заданы), иначе используется 2.0, 2.8, ...</div>
          </div>
        )}

        {/* Кнопка запуска */}
        <button onClick={handleSubmit} className="w-full py-3 bg-green-600 text-white font-medium rounded-lg hover:bg-green-700 transition-colors mb-4">
          Запустить моделирование
        </button>

        {/* Результаты алгоритма 1 */}
        {results1 && (
          <div className="mt-4 p-4 border rounded bg-gray-50">
            <h3 className="font-semibold mb-2">Результаты (алгоритм 1)</h3>
            <div>Запусков: {results1.times.length}</div>
            <div>Среднее время: {results1.mean.toFixed(4)}</div>
            <div>Дисперсия: {results1.variance.toFixed(4)}</div>
            <div className="mt-4">
              <h4 className="font-medium mb-2">Гистограмма распределения времени</h4>
              <Histogram histogram={results1.histogram} />
            </div>
            <div className="mt-4">
              <h4 className="font-medium mb-2">По сценарию (аггрегированно)</h4>
              {Object.entries(results1.perScenario).map(([k,v]) => (
                <div key={k}>Сценарий {k}: запусков {v.runs}, среднее время { (v.runs ? (v.totalTime / v.runs).toFixed(4) : '0') }, ср. шаги { (v.runs ? (v.totalSteps / v.runs).toFixed(2) : '0') }</div>
              ))}
            </div>
          </div>
        )}

        {/* Результаты алгоритма 2 */}
        {results && (
          <div className="mt-4 p-4 border rounded bg-gray-50">
            <h3 className="font-semibold mb-2">Результаты (алгоритм 2)</h3>
            <div>Обработано заявок: {results.res.processedCount}</div>
            <div>Аннулировано заявок: {results.res.cancelledCount}</div>
            <div>Среднее время ожидания (сумма): {results.res.totalWaitingTime.toFixed(4)}</div>
            <div>Среднее время обслуживания (сумма): {results.res.totalServiceTime.toFixed(4)}</div>
            <div>Суммарная задержка: {results.res.totalDelayTime.toFixed(4)}</div>
            <div>Суммарное время простоя: {results.res.totalDowntime.toFixed(4)}</div>
            <div>Интеграл длины очереди: {results.res.areaQueue.toFixed(4)}, ср. длина = {results.res.avgQueue.toFixed(4)}</div>
            <div>Потери от задержек: {results.res.lossFromDelay.toFixed(4)}</div>
            <div>Потери от простоев: {results.res.lossFromDowntime.toFixed(4)}</div>
            <div>Итого потери: {results.res.totalLoss.toFixed(4)}</div>
            <div>Условная эффективность: {results.res.efficiency.toFixed(4)}</div>
            {csvUrl && (
              <div className="mt-2">
                <a href={csvUrl} download="simulation_results_algo2.csv" className="text-sm text-blue-600 underline">Скачать CSV детальных результатов</a>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
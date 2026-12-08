'use strict'

import {
  identity,
  isArray,
  isFunction,
  isNumber,
  isObject,
  isString,
  result,
  noop,
} from './util.js'

const defaultFieldConfig = {
  construct: identity,
  enumerable: true,
  required: false,
  format: identity,
  parse: identity,
}

const defaultGlobalConfig = {
  castString: true,
  parseNumbers: true,
  onChangeListener: () => noop,
  extraProperties: false,
  strictRequired: false,
  embedPlainData: true,
  preInit: identity,
  postInit: identity,
  types: {},
}

const unset = Symbol('unset')

function readKeyPart(value) {
  return value instanceof Date ? value.getTime() : value
}

function createKeyReader({ cacheKey }) {
  if (isFunction(cacheKey)) {
    return cacheKey
  }
  if (!isArray(cacheKey)) {
    return null
  }
  if (cacheKey.length === 1) {
    const [prop] = cacheKey
    return (obj) => readKeyPart(obj[prop])
  }
  return (obj) => cacheKey.map((prop) => readKeyPart(obj[prop])).join('|<3|')
}

function createPlainGetter(fieldConfig, fieldName, instance, _data) {
  const { format } = fieldConfig
  if (format === identity) {
    return () => _data[fieldName]
  }
  return () => format(_data[fieldName], instance, fieldConfig)
}

function createComputedGetter({ get, readKey }, instance) {
  if (!readKey) {
    return () => get(instance)
  }
  let cachedKey = unset
  let cachedValue
  return () => {
    const key = readKey(instance)
    if (key == null || key !== cachedKey) {
      cachedValue = get(instance)
      cachedKey = key == null ? unset : key
    }
    return cachedValue
  }
}

function isEnabled(logger) {
  return logger.enabled !== false
}

function modelz(globalConfig) {
  const {
    castString,
    debug,
    embedPlainData,
    extraProperties,
    onChangeListener,
    parseNumbers,
    postInit,
    preInit,
    strictRequired,
    types,
  } = {
    ...defaultGlobalConfig,
    ...globalConfig,
  }
  const debugCreate = debug && debug.extend('create')
  const debugWarn = debug && debug.extend('warn')
  const builtInConstructors = new WeakSet()

  function getConstructor(item, fieldName) {
    const builtIns = {
      string(value) {
        if (isString(value)) {
          return value
        }
        if (castString) {
          return '' + value
        }
        throw Error(`Expect a string for "${fieldName}", got "${value}"`)
      },
      number(value) {
        if (isNumber(value)) {
          return value
        }
        if (isString(value) && parseNumbers) {
          return parseFloat(value)
        }
        throw Error(`Expect a number for "${fieldName}", got "${value}"`)
      },
      boolean(value) {
        return !!value
      },
      array(value) {
        return [...value]
      },
      object(value) {
        return { ...value }
      },
      date(value) {
        return new Date(value)
      },
      identity,
    }
    const constructors = { ...builtIns, ...types }

    if (isFunction(item)) {
      return item
    }
    if (constructors[item] == null) {
      throw Error(
        `Try to use unknown type "${item}" as type for "${fieldName}"`
      )
    }
    if (constructors[item] === builtIns[item]) {
      builtInConstructors.add(constructors[item])
    }
    return constructors[item]
  }
  function parseConfig(fieldConfig, fieldName) {
    if (isObject(fieldConfig)) {
      if (isFunction(fieldConfig.construct)) {
        // constructor
        return fieldConfig
      }

      if (isString(fieldConfig.type)) {
        // type
        return {
          construct: getConstructor(fieldConfig.type, fieldName),
          ...fieldConfig,
        }
      }

      if (isFunction(fieldConfig.get)) {
        return {
          readKey: createKeyReader(fieldConfig),
          get: fieldConfig.get,
          set: fieldConfig.set,
          enumerable: fieldConfig.enumerable || false,
        }
      }
    }

    if (isArray(fieldConfig) && fieldConfig.length === 2) {
      // short syntax without default [type, required]
      const [type, required] = fieldConfig
      return {
        construct: getConstructor(type, fieldName),
        required,
      }
    }

    if (isArray(fieldConfig) && fieldConfig.length === 3) {
      // short syntax [type, required, default]
      const [type, required, defaultValue] = fieldConfig
      return {
        construct: getConstructor(type, fieldName),
        required,
        default: defaultValue,
      }
    }

    if (isFunction(fieldConfig)) {
      // plain construct
      return {
        construct: fieldConfig,
      }
    }

    if (isString(fieldConfig)) {
      try {
        // init by type
        return {
          construct: getConstructor(fieldConfig, fieldName),
        }
      } catch (e) {
        // fail silently and try next init
      }
    }

    try {
      // init by default
      return {
        construct: getConstructor(typeof fieldConfig, fieldName),
        required: true,
        default: fieldConfig,
      }
    } catch (e) {
      throw new Error(
        `No proper config handler found for config:\n${JSON.stringify(
          fieldConfig
        )}`
      )
    }
  }

  return function Schema(fields, config) {
    config = {
      embedPlainData,
      extraProperties,
      strictRequired,
      preInit,
      postInit,
      onChangeListener,
      ...config,
    }
    const modelName = config.name ? config.name : 'instance'
    const thisSchema = { modelName }
    let fieldConfigs

    function getFieldConfigs() {
      if (fieldConfigs) {
        return fieldConfigs
      }
      const parsedConfigs = {}
      for (const fieldName in fields) {
        parsedConfigs[fieldName] = {
          ...defaultFieldConfig,
          ...parseConfig(fields[fieldName], fieldName),
        }
      }
      fieldConfigs = parsedConfigs
      return fieldConfigs
    }

    function warnAboutIgnoredProperties(sourceData) {
      const ignoredProperties = Object.keys(sourceData).filter(
        (key) => !(key in fields)
      )
      if (ignoredProperties.length) {
        debugWarn(
          `The properties %o are not defined on target ${modelName} and will therefore be dropped.`,
          ignoredProperties
        )
      }
    }

    return function construct(sourceData) {
      if (sourceData == null) {
        sourceData = {}
      }
      if (debugCreate && isEnabled(debugCreate)) {
        debugCreate(`constructing ${modelName} with data %O`, sourceData)
      }
      if (sourceData._schema === thisSchema) {
        return sourceData
      }
      const _data = {}

      let instance = {}
      if (config.extraProperties) {
        instance = { ...sourceData }
      } else if (debugWarn && isEnabled(debugWarn)) {
        warnAboutIgnoredProperties(sourceData)
      }

      if (config.embedPlainData) {
        Object.defineProperty(instance, '_data', {
          get: () => _data,
          enumerable: false,
        })
      }
      Object.defineProperty(instance, '_isInitialized', {
        get: () => true,
        enumerable: false,
      })
      Object.defineProperty(instance, '_schema', {
        get: () => thisSchema,
        enumerable: false,
      })
      instance = config.preInit(instance)
      const onChange = config.onChangeListener(instance)
      const parsedFieldConfigs = getFieldConfigs()
      for (const fieldName in parsedFieldConfigs) {
        const fieldConfig = parsedFieldConfigs[fieldName]
        const isComputedProp = !!fieldConfig.get
        const { format, parse } = fieldConfig
        const rejectsEmptyValues =
          config.strictRequired &&
          fieldConfig.required &&
          builtInConstructors.has(fieldConfig.construct)
        Object.defineProperty(instance, fieldName, {
          enumerable: fieldConfig.enumerable,
          get: isComputedProp
            ? createComputedGetter(fieldConfig, instance)
            : createPlainGetter(fieldConfig, fieldName, instance, _data),
          set: function (value) {
            if (isComputedProp && !fieldConfig.set) return
            value = parse(value, instance, fieldConfig)
            const oldValue = instance[fieldName]
            if (fieldConfig.set) {
              fieldConfig.set(instance, value)
            } else if (value == null && rejectsEmptyValues) {
              throw Error('No value set for ' + fieldName)
            } else if (value == null && !fieldConfig.required) {
              _data[fieldName] = value = null
            } else {
              _data[fieldName] = fieldConfig.construct(
                value,
                instance,
                fieldConfig
              )
            }
            onChange(fieldName, value, oldValue)
          },
        })
        if (isComputedProp) continue
        if (sourceData[fieldName] != null) {
          instance[fieldName] = sourceData[fieldName]
        } else if (fieldConfig.hasOwnProperty('default')) {
          instance[fieldName] = result(fieldConfig.default, sourceData)
        } else if (fieldConfig.required) {
          throw Error('No value set for ' + fieldName)
        } else {
          // default to null if it's not a computed prop
          instance[fieldName] = null
        }
      }
      instance = config.postInit(instance)
      if (!config.extraProperties) {
        Object.seal(instance)
      }
      return instance
    }
  }
}

export default modelz

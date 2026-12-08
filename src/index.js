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

function createComputedGetter({ format, get, readKey }, instance) {
  if (!readKey) {
    return () => format(get(instance))
  }
  let cachedKey = unset
  let cachedValue
  return () => {
    const key = readKey(instance)
    if (key == null || key !== cachedKey) {
      cachedValue = get(instance)
      cachedKey = key == null ? unset : key
    }
    return format(cachedValue)
  }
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
    types,
  } = {
    ...defaultGlobalConfig,
    ...globalConfig,
  }
  function getConstructor(item, fieldName) {
    const constructors = {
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
      ...types,
    }

    if (isFunction(item)) {
      return item
    }
    if (constructors[item] == null) {
      throw Error(
        `Try to use unknown type "${item}" as type for "${fieldName}"`
      )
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
      preInit,
      postInit,
      onChangeListener,
      ...config,
    }
    const modelName = config.name ? config.name : 'instance'
    const thisSchema = { modelName }
    return function construct(sourceData = {}) {
      debug &&
        debug.extend('create')(
          `constructing ${modelName} with data %O`,
          sourceData
        )
      if (sourceData._schema === thisSchema) {
        return sourceData
      }
      const _data = {}

      let instance = {}
      if (config.extraProperties) {
        instance = { ...sourceData }
      } else if (debug) {
        const fieldKeys = Object.keys(fields)
        const ignoredProperties = Object.keys(sourceData).filter(
          (key) => !fieldKeys.includes(key)
        )
        if (ignoredProperties.length) {
          debug.extend('warn')(
            `The properties %o are not defined on target ${modelName} and will therefore be dropped.`,
            ignoredProperties
          )
        }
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
      for (const fieldName in fields) {
        const fieldConfig = {
          ...defaultFieldConfig,
          ...parseConfig(fields[fieldName], fieldName),
        }
        const isComputedProp = !!fieldConfig.get
        const { format, parse } = fieldConfig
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
            } else if (!fieldConfig.required && value == null) {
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
      if (!extraProperties) {
        Object.seal(instance)
      }
      return instance
    }
  }
}

export default modelz

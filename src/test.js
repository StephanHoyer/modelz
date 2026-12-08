'use strict'

import models from './index.js'
import o from 'ospec'

function barThing(name) {
  return {
    what() {
      return `this is a bar named "${name}"`
    },
    type: 'typeBar',
  }
}

function collection(type) {
  return function (arr) {
    return [].concat(arr.map(type))
  }
}

const Schema = models()

const fooModel = Schema(
  {
    // required string with default
    type: ['string', true, 'typeFoo'],
    // required number with default
    baz: 123,
    numberWithoutDefault: 'number',
    stringWithoutDefault: 'string',
    // required string without default
    bar: ['string', true],
    // required number with default
    count: ['number', true, 1],
    // required number with default as function
    randomNumber: ['number', true, Math.random],
    // required number with default that depends on initial data
    countPlus1: ['number', true, (initialData) => initialData.count + 1],
    // optional child model without default
    barThing: barThing,
    // optional child model as object config
    barThing2: {
      construct: barThing,
    },
    // optional child collection without default
    barThingList: collection(barThing),
  },
  {
    preInit(foo) {
      foo.onChange = () => {}
      return foo
    },
    onChangeListener: function (foo) {
      return (...args) => foo.onChange(...args)
    },
    postInit(foo) {
      foo.getPrefixedBar = function (prefix) {
        return prefix + foo.bar
      }
      return foo
    },
  }
)

const foo = fooModel({
  bar: 'this is a foo',
  numberWithoutDefault: 0,
  stringWithoutDefault: '',
  count: 7,
  barThing: 'my super bar',
  barThing2: 'my super super bar',
  barThingList: ['bar1', 'bar2', 'bar3'],
})

o.spec('Schema', function () {
  o('# Basics', function () {
    o(foo.type).equals('typeFoo')
    o(foo.count).equals(7)
    o(foo.countPlus1).equals(8)
    o(foo.randomNumber >= 0).equals(true)
    o(foo.randomNumber < 1).equals(true)
    o(foo.baz).equals(123)
    o(foo.numberWithoutDefault).equals(0)
    o(foo.stringWithoutDefault).equals('')
    o(foo.getPrefixedBar('ATTENTION: ')).equals('ATTENTION: this is a foo')
    o(foo.barThing.type).equals('typeBar')
    o(foo.barThing.what()).equals('this is a bar named "my super bar"')
    o(foo.barThing2.what()).equals('this is a bar named "my super super bar"')
    o(foo.barThingList.length).equals(3)
    o(foo.barThingList[1].what()).equals('this is a bar named "bar2"')
    const throwError = o.spy()
    try {
      fooModel({
        barThing: 'aa',
        barThingList: [],
      })
    } catch (e) {
      throwError(e)
    }
    o(throwError.callCount).equals(1)

    foo.onChange = o.spy()
    foo.bar = 'new bar'

    const [key, value, oldValue] = foo.onChange.args
    o(key).equals('bar')
    o(value).equals('new bar')
    o(oldValue).equals('this is a foo')
  })

  o('# Arrays/Collections', function () {
    const stringCollection = function (strings) {
      const arr = [].concat(strings.map((a) => a.toString()))
      arr.last = () => arr[arr.length - 1]
      return arr
    }

    const schema = Schema({
      list: stringCollection,
    })

    const testObj = schema({
      list: ['haha', 'huhu', 'hoho'],
    })

    o(testObj.list.last()).equals('hoho')

    testObj.list = ['reassigned', 'list']
    o(testObj.list.last()).equals('list')
  })

  o('# Defaults for complex types', function () {
    const schema = Schema({
      // default arrays
      arrayProp: ['array', true, ['foo']],
      // default objects
      objProp: ['object', true, { bar: 'foo' }],
    })
    const first = schema()
    const second = schema()
    first.arrayProp.push('bar')
    first.objProp.baz = 'foz'
    o(second.arrayProp).deepEquals(['foo'])
    o(second.objProp).deepEquals({ bar: 'foo' })
  })

  o('# null/undefined handling', function () {
    const model = Schema({
      optionalString: 'string',
      mandatoryStringWithDefault: ['string', true, 'DEFAULT'],
      mandatoryStringWithEmptyDefault: ['string', true, ''],
    })

    const a = model()
    o(a.optionalString).equals(null)
    o(a.mandatoryStringWithDefault).equals('DEFAULT')
    o(a.mandatoryStringWithEmptyDefault).equals('')

    const b = model({
      optionalString: null,
      mandatoryStringWithDefault: 'xx',
      mandatoryStringWithEmptyDefault: 'yy',
    })
    o(b.optionalString).equals(null)
    o(b.mandatoryStringWithDefault).equals('xx')
    o(b.mandatoryStringWithEmptyDefault).equals('yy')

    const c = model({
      mandatoryStringWithDefault: null,
      mandatoryStringWithEmptyDefault: null,
    })
    o(c.optionalString).equals(null)
    o(c.mandatoryStringWithDefault).equals('DEFAULT')
    o(c.mandatoryStringWithEmptyDefault).equals('')

    const d = model({
      mandatoryStringWithDefault: undefined,
      mandatoryStringWithEmptyDefault: undefined,
    })
    o(d.optionalString).equals(null)
    o(d.mandatoryStringWithDefault).equals('DEFAULT')
    o(d.mandatoryStringWithEmptyDefault).equals('')
  })

  o('# strictRequired', function () {
    const fields = {
      optionalString: 'string',
      requiredString: ['string', true, 'DEFAULT'],
      requiredNumber: ['number', true, 1],
      requiredBoolean: ['boolean', true, true],
      requiredObject: ['object', true, {}],
    }
    const testObj = Schema(fields, { strictRequired: true })()

    for (const fieldName of [
      'requiredString',
      'requiredNumber',
      'requiredBoolean',
      'requiredObject',
    ]) {
      for (const emptyValue of [null, undefined]) {
        let message
        try {
          testObj[fieldName] = emptyValue
        } catch (error) {
          message = error.message
        }
        o(message).equals(`No value set for ${fieldName}`)
      }
    }
    o(testObj.requiredString).equals('DEFAULT')
    o(testObj.requiredNumber).equals(1)
    o(testObj.requiredBoolean).equals(true)

    testObj.optionalString = 'set'
    testObj.optionalString = undefined
    o(testObj.optionalString).equals(null)

    let message
    try {
      models({ strictRequired: true })({ name: ['string', true, undefined] })()
    } catch (error) {
      message = error.message
    }
    o(message).equals('No value set for name')

    const lenientSchema = models({ strictRequired: true })(fields, {
      strictRequired: false,
    })
    const lenientObj = lenientSchema()
    lenientObj.requiredObject = null
    o(lenientObj.requiredObject).deepEquals({})
  })

  o('# Required fields without strictRequired', function () {
    const testObj = Schema({
      requiredString: ['string', true, 'DEFAULT'],
      requiredBoolean: ['boolean', true, true],
      requiredObject: ['object', true, () => undefined],
    })()

    o(testObj.requiredObject).deepEquals({})
    testObj.requiredObject = { a: 1 }
    testObj.requiredObject = undefined
    o(testObj.requiredObject).deepEquals({})
    testObj.requiredBoolean = null
    o(testObj.requiredBoolean).equals(false)
    testObj.requiredString = null
    o(testObj.requiredString).equals('null')
  })

  o('# null/undefined on required fields with a custom type', function () {
    let count = 0
    const createId = (value) => value || `generated${++count}`
    const typedModel = models({
      strictRequired: true,
      types: { id: createId },
    })({
      id: ['id', true, undefined],
    })
    const typedObj = typedModel()
    o(typedObj.id).equals('generated1')
    typedObj.id = null
    o(typedObj.id).equals('generated2')
    typedObj.id = undefined
    o(typedObj.id).equals('generated3')

    const constructObj = Schema(
      { id: [createId, true, undefined] },
      { strictRequired: true }
    )()
    o(constructObj.id).equals('generated4')
    constructObj.id = null
    o(constructObj.id).equals('generated5')
  })

  o('# Construction without data', function () {
    const model = Schema({ a: ['string', true, 'A'], b: 'number' })

    o(model(null).a).equals('A')
    o(model(null).b).equals(null)
    o(model(undefined).a).equals('A')
  })

  o('# Field configs are parsed once per schema', function () {
    const readType = o.spy()
    const types = {
      get custom() {
        readType()
        return (value) => `typed(${value})`
      },
    }
    const model = models({ types })({ a: 'custom' })

    o(readType.callCount).equals(0)
    o(model({ a: 1 }).a).equals('typed(1)')
    o(model({ a: 2 }).a).equals('typed(2)')
    o(readType.callCount).equals(1)
  })

  o('# Debug', function () {
    function createLogger(enabled) {
      const log = o.spy()
      const extend = o.spy(() => {
        const logger = (...args) => log(...args)
        logger.enabled = enabled
        return logger
      })
      return { extend, log }
    }

    const enabledLogger = createLogger(true)
    const enabledModel = models({ debug: enabledLogger })({ a: 'string' })
    enabledModel({ a: 'a', unknown: 1 })
    enabledModel({ a: 'b' })
    o(enabledLogger.extend.callCount).equals(2)
    o(enabledLogger.log.callCount).equals(3)

    const disabledLogger = createLogger(false)
    const disabledModel = models({ debug: disabledLogger })({ a: 'string' })
    disabledModel({ a: 'a', unknown: 1 })
    disabledModel({ a: 'b' })
    o(disabledLogger.extend.callCount).equals(2)
    o(disabledLogger.log.callCount).equals(0)
  })

  o('# Extra properties per schema', function () {
    const openModel = Schema({ a: 'string' }, { extraProperties: true })
    const openObj = openModel({ a: 'a' })
    openObj.added = 'later'
    o(openObj.added).equals('later')
    o(Object.isSealed(openObj)).equals(false)

    const sealedModel = models({ extraProperties: true })(
      { a: 'string' },
      { extraProperties: false }
    )
    const sealedObj = sealedModel({ a: 'a', dropped: 1 })
    o(sealedObj.dropped).equals(undefined)
    o(Object.isSealed(sealedObj)).equals(true)
  })

  o('# Extra properties', function () {
    let schema = Schema({})
    let testObj = schema({ bar: 'huhu' })
    o(testObj.bar).equals(undefined)
    schema = Schema(
      {},
      {
        extraProperties: true,
      }
    )
    testObj = schema({ bar: 'huhu' })
    o(testObj.bar).equals('huhu')
  })

  o.spec('# Computed properties', function () {
    o('basic usage', function () {
      const aChanged = o.spy()
      const bChanged = o.spy()
      const abChanged = o.spy()
      const schema = Schema(
        {
          a: 'string',
          b: 'string',
          ab: {
            get: function (testObj) {
              return testObj.a + '|' + testObj.b
            },
            set: function (testObj, value) {
              ;[testObj.a, testObj.b] = value.split('|')
            },
          },
          enumeratedAb: {
            get: function (testObj) {
              return testObj.a + '|' + testObj.b
            },
            enumerable: true,
          },
        },
        {
          onChangeListener: function () {
            return function (key, newValue, oldValue) {
              if (key === 'a') {
                aChanged(oldValue, newValue)
              }
              if (key === 'b') {
                bChanged(oldValue, newValue)
              }
              if (key === 'ab') {
                abChanged(oldValue, newValue)
              }
            }
          },
        }
      )
      const testObj = schema({ a: 'AA', b: 'BB' })
      o(testObj.ab).equals('AA|BB')
      testObj.ab = 'CC|DD'
      o(testObj.a).equals('CC')
      o(testObj.b).equals('DD')
      o(aChanged.args).deepEquals(['AA', 'CC'])
      o(bChanged.args).deepEquals(['BB', 'DD'])
      o(abChanged.args).deepEquals(['AA|BB', 'CC|DD'])
      o(JSON.stringify(testObj)).equals(
        '{"a":"CC","b":"DD","enumeratedAb":"CC|DD"}'
      )
    })

    o(
      'it should ignore set (and therefore get() to fetch the old value)for computed property without set()',
      function () {
        const schema = Schema({
          ab: {
            get: () => {
              throw new Error('Should not call get during set if not defined')
            },
          },
        })
        schema({ ab: 'XX|YY' })
      }
    )

    o(
      'it should not trigger set (and therefore get() to fetch the old value) on init',
      function () {
        const schema = Schema({
          ab: {
            get: () => {
              throw new Error('Should not call get on init')
            },
            set: () => {
              throw new Error('Should not call set on init')
            },
          },
        })
        schema({ ab: 'XX|YY' })
      }
    )
  })

  o('cache property', function () {
    const getCacheKeySpy = o.spy()
    const getXSpy = o.spy()
    const modelX = Schema({
      x: {
        get: getXSpy,
        cacheKey: (obj) => {
          getCacheKeySpy(obj)
          return getCacheKeySpy.callCount <= 2 ? 'cacheKey' : 'third call'
        },
      },
    })
    const xObj = modelX()
    xObj.x
    o({}.propertyIsEnumerable.call(xObj, 'x')).equals(false)
    o(getXSpy.args[0]).equals(xObj)
    o(getXSpy.callCount).equals(1)
    o(getCacheKeySpy.args[0]).equals(xObj)
    o(getCacheKeySpy.callCount).equals(1)
    xObj.x
    o(getCacheKeySpy.callCount).equals(2)
    o(getXSpy.callCount).equals(1)
    xObj.x
    o(getCacheKeySpy.callCount).equals(3)
    o(getXSpy.callCount).equals(2)
    const someDate = new Date()
    const getASpy = o.spy()
    const modelA = Schema({
      aDep: ['string', true, 'A'],
      aDateDep: ['date', true, someDate],
      a: {
        get: getASpy,
        cacheKey: ['aDep', 'aDateDep'],
      },
    })
    const aObj = modelA()
    aObj.a
    o(getASpy.args[0]).equals(aObj)
    o(getASpy.callCount).equals(1)
    aObj.a
    o(getASpy.callCount).equals(1)
    aObj.aDep = 'B'
    aObj.a
    o(getASpy.callCount).equals(2)
    aObj.a
    o(getASpy.callCount).equals(2)
    aObj.aDep = 'C'
    aObj.a
    o(getASpy.callCount).equals(3)
    aObj.aDateDep = new Date(someDate.getTime() + 1)
    aObj.a
    o(getASpy.callCount).equals(4)
  })

  o('computed property without cache key', function () {
    const getSpy = o.spy((obj) => obj.a * 2)
    const model = Schema({ a: 'number', double: { get: getSpy } })({ a: 1 })

    o(model.double).equals(2)
    o(model.double).equals(2)

    o(getSpy.callCount).equals(2)
    o(Object.keys(model._data)).deepEquals(['a'])
  })

  o('cache property by one field', function () {
    const getSpy = o.spy((obj) => obj.a * 2)
    const model = Schema({
      a: 'number',
      double: { get: getSpy, cacheKey: ['a'] },
    })({ a: 1 })

    o(model.double).equals(2)
    o(model.double).equals(2)
    o(getSpy.callCount).equals(1)

    model.a = 2

    o(model.double).equals(4)
    o(getSpy.callCount).equals(2)
  })

  o('cache property by one date field', function () {
    const getSpy = o.spy((obj) => obj.changedAt.getFullYear())
    const model = Schema({
      changedAt: 'date',
      year: { get: getSpy, cacheKey: ['changedAt'] },
    })({ changedAt: '2020-06-01' })

    o(model.year).equals(2020)
    model.changedAt = '2020-06-01'
    o(model.year).equals(2020)
    o(getSpy.callCount).equals(1)

    model.changedAt = '2021-06-01'

    o(model.year).equals(2021)
    o(getSpy.callCount).equals(2)
  })

  o('double init', function () {
    const initA = o.spy((a) => a)
    const initB = o.spy((a) => a)
    const modalA = Schema({}, { postInit: initA, modelName: 'a' })
    const modalB = Schema({}, { postInit: initB, modelName: 'b' })

    const a = modalA()
    o(initA.callCount).equals(1)
    modalA(a)
    o(initA.callCount).equals(1)
    modalB(a)
    o(initB.callCount).equals(1)
  })

  o('parse/format', function () {
    const model = Schema({
      a: {
        type: 'string',
        format: (value) => `get(${value})`,
        parse: (value, obj) => `set(${value}) objX(${obj.x})`,
      },
      x: 'string',
    })
    const testObj = model({ a: 'a', x: 'x' })
    o(testObj._data.a).equals('set(a) objX(undefined)') // initial set of a where x is not set yet
    o(testObj.a).equals('get(set(a) objX(undefined))')
    testObj.a = 'b'
    o(testObj._data.a).equals('set(b) objX(x)')
    o(testObj.a).equals('get(set(b) objX(x))')
  })
})

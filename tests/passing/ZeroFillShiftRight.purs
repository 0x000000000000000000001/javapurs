module Main where

import Prelude

import Data.Int.Bits (zshr)
import Effect (Effect)
import Effect.Console (log)
import Test.Assert (assertEqual)

foreign import opaqueInt :: Int -> Int

main :: Effect Unit
main = do
  -- Keep the shared compiler fixture's eight assertions intact.
  assertEqual { actual: zshr (-8) 0, expected: -8 }
  assertEqual { actual: zshr (-8) 32, expected: -8 }
  assertEqual { actual: zshr (-8) (-32), expected: -8 }
  assertEqual { actual: zshr (-1) 1, expected: 2147483647 }
  assertEqual { actual: zshr bottom 1, expected: 1073741824 }
  assertEqual { actual: zshr (-8) 33, expected: 2147483644 }
  assertEqual { actual: zshr (-8) (-1), expected: 1 }
  assertEqual { actual: zshr 8 1, expected: 4 }
  -- Constant folding and the dynamic Java operator must agree on signed Int.
  assertEqual { actual: zshr (-8) 0 == -8, expected: true }
  assertEqual { actual: zshr (opaqueInt (-8)) 0 == -8, expected: true }
  log "Done"

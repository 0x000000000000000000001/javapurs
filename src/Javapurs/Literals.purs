-- | Scalar literals shared by ordinary translation and consuming workers.
-- | The ownership path must preserve the same Object wrappers and IEEE values.
module Javapurs.Literals (charLiteral, intLiteral, numberLiteral) where

import Prelude

import Data.String.CodeUnits as CodeUnits
import Javapurs.JavaAst (JavaExpr(..))

-- PureScript Char uses the FFI's one-character String ABI, never Character.
-- JavaString delegates escaping to the common printer.
charLiteral :: Char -> JavaExpr
charLiteral = JavaString <<< CodeUnits.singleton

-- Constant folding can yield an unsigned Int (for example -8 >>> 0). Narrow
-- it just as Java's runtime Int operations do; the L keeps the source literal
-- legal before the cast. In-range literals retain their usual representation.
intLiteral :: Int -> String
intLiteral value
  | value < -2147483648 || value > 2147483647 = "((int) " <> show value <> "L)"
  | otherwise = show value

-- JavaScript show uses names that are not Java expressions for special Number
-- values. Java constants preserve those values; -0.0 must also keep its sign.
numberLiteral :: Number -> String
numberLiteral n =
  let
    positiveInfinity = 1.0 / 0.0
    negativeInfinity = -1.0 / 0.0
  in if n /= n then "Double.NaN"
     else if n == positiveInfinity then "Double.POSITIVE_INFINITY"
     else if n == negativeInfinity then "Double.NEGATIVE_INFINITY"
     else if n == 0.0 then if 1.0 / n == negativeInfinity then "-0.0" else "0.0"
     else show n

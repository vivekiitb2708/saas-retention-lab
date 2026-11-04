import unittest
import numpy as np
from train import generate,split_masks,evaluate,select_threshold
class FraudTest(unittest.TestCase):
    def test_determinism(self):
        a=generate(n=1000);b=generate(n=1000)
        for x,y in zip(a,b):np.testing.assert_array_equal(x,y)
        self.assertEqual(a[0].shape,(1000,6))
        self.assertTrue(np.isfinite(a[0]).all())
    def test_temporal_boundaries(self):
        days=np.array([0,107,108,143,144,179]);a,b,c=split_masks(days)
        np.testing.assert_array_equal(a,[1,1,0,0,0,0])
        np.testing.assert_array_equal(b,[0,0,1,1,0,0])
        np.testing.assert_array_equal(c,[0,0,0,0,1,1])
    def test_confusion_and_cost(self):
        r=evaluate(np.array([0,0,1,1]),np.array([.1,.8,.9,.2]),.5)
        self.assertEqual([r[k] for k in ['tn','fp','fn','tp']],[1,1,1,1])
        self.assertEqual(r['illustrative_cost'],26)
        self.assertEqual(r['precision'],.5);self.assertEqual(r['recall'],.5)
    def test_threshold_selection(self):
        y=np.array([0,0,1,1]);s=np.array([.01,.02,.8,.9])
        r=select_threshold(y,s)
        self.assertEqual(r['illustrative_cost'],0)
        self.assertGreater(r['threshold'],.02);self.assertLessEqual(r['threshold'],.8)
if __name__=='__main__':unittest.main()

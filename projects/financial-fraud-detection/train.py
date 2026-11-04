"""Simulated transaction classification; never use this model for financial decisions."""
from pathlib import Path
import json
import numpy as np
import joblib
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import average_precision_score,precision_recall_curve,confusion_matrix,precision_score,recall_score,roc_auc_score
ROOT=Path(__file__).resolve().parent
FEATURES=['log_amount','hour','distance_km','prior_transactions_1h','new_device','account_age_days']


def generate(seed=2708,n=30000):
    rng=np.random.default_rng(seed)
    days=np.sort(rng.integers(0,180,n))
    amount=np.clip(rng.lognormal(3.5,1.3,n),1,15000)
    hour=rng.integers(0,24,n)
    distance=np.clip(rng.exponential(35,n)+rng.binomial(1,.08,n)*rng.uniform(200,1500,n),0,2000)
    velocity=rng.poisson(1.2,n)+rng.binomial(1,.04,n)*rng.integers(3,10,n)
    new_device=rng.binomial(1,.12,n)
    age=np.clip(rng.exponential(450,n),1,3000)
    X=np.column_stack([np.log1p(amount),hour,distance,velocity,new_device,age])
    # A stochastic latent rule generates labels, not an input feature. Irreducible noise remains.
    logit=(-6.5+.55*np.maximum(np.log1p(amount)-4,0)+.002*distance+.45*velocity+
           1.5*new_device+.8*(hour<5)+.8*(age<30)+.7*new_device*(velocity>3))
    probability=1/(1+np.exp(-logit));y=rng.binomial(1,probability)
    return X,y,days


def split_masks(days):
    return days<108,(days>=108)&(days<144),days>=144


def evaluate(y,scores,threshold):
    pred=(scores>=threshold).astype(int)
    tn,fp,fn,tp=confusion_matrix(y,pred,labels=[0,1]).ravel()
    return {'threshold':float(threshold),'tn':int(tn),'fp':int(fp),'fn':int(fn),'tp':int(tp),
      'precision':float(precision_score(y,pred,zero_division=0)),
      'recall':float(recall_score(y,pred,zero_division=0)),
      'average_precision':float(average_precision_score(y,scores)),
      'roc_auc':float(roc_auc_score(y,scores)),
      'alert_rate':float(pred.mean()),'illustrative_cost':int(fp+25*fn)}


def select_threshold(y,scores):
    # Only validation observations supplied here. Costs: FP=1, FN=25 arbitrary units.
    candidates=np.r_[np.linspace(.005,.5,100),.75,1.01]
    rows=[evaluate(y,scores,t) for t in candidates]
    # Tie: fewer alerts, then higher threshold. Selection ignores test labels.
    return min(rows,key=lambda r:(r['illustrative_cost'],r['alert_rate'],-r['threshold']))


def main():
    X,y,days=generate();train,val,test=split_masks(days)
    assert not np.any(train&val) and not np.any(train&test) and not np.any(val&test)
    assert np.all(train|val|test) and days[train].max()<days[val].min()<days[test].min()
    models={'logistic_regression':make_pipeline(StandardScaler(),LogisticRegression(max_iter=1000,random_state=2708)),
            'random_forest':RandomForestClassifier(n_estimators=150,max_depth=10,min_samples_leaf=20,random_state=2708,n_jobs=1)}
    validation={}
    for name,model in models.items():
        model.fit(X[train],y[train]);validation[name]=select_threshold(y[val],model.predict_proba(X[val])[:,1])
    selected=min(validation,key=lambda name:(validation[name]['illustrative_cost'],name))
    threshold=validation[selected]['threshold']
    # Lock model and threshold before using test labels. No refit on validation.
    test_results={};test_scores={}
    for name,model in models.items():
        scores=model.predict_proba(X[test])[:,1];test_scores[name]=scores
        test_results[name]=evaluate(y[test],scores,validation[name]['threshold'])
    baseline_scores=np.full(test.sum(),y[train].mean())
    test_results['no_alert_baseline']=evaluate(y[test],baseline_scores,1.01)
    # A predefined heuristic (not tuned to held-out data).
    rule=((X[test,0]>np.log1p(500)) & ((X[test,4]==1)|(X[test,3]>=5))).astype(float)
    test_results['fixed_rule_baseline']=evaluate(y[test],rule,.5)
    data={'data_kind':'synthetic','seed':2708,'transactions':len(y),'feature_names':FEATURES,
      'split':{name:{'rows':int(mask.sum()),'fraud_cases':int(y[mask].sum()),'fraud_rate':float(y[mask].mean()),'day_range':[int(days[mask].min()),int(days[mask].max())]} for name,mask in [('train',train),('validation',val),('test',test)]},
      'selection_policy':'minimum validation FP + 25 * FN; test is evaluation only',
      'selected_model':selected,'selected_threshold':threshold,'validation':validation,'test':test_results}
    out=ROOT/'reports';out.mkdir(exist_ok=True)
    (out/'metrics.json').write_text(json.dumps(data,indent=2))
    modeldir=ROOT/'artifacts';modeldir.mkdir(exist_ok=True)
    joblib.dump({'model':models[selected],'threshold':threshold,'feature_names':FEATURES},modeldir/'model.joblib')
    np.savez_compressed(modeldir/'synthetic_transactions.npz',X=X,y=y,days=days)
    plt.rcParams.update({'font.size':11,'svg.fonttype':'none'})
    fig,ax=plt.subplots(figsize=(8,5))
    for name,scores in test_scores.items():
        precision,recall,_=precision_recall_curve(y[test],scores)
        ax.step(recall,precision,where='post',label=f"{name.replace('_',' ')} (AP {test_results[name]['average_precision']:.3f})")
    ax.axhline(y[test].mean(),color='gray',linestyle='--',label=f'Prevalence {y[test].mean():.3f}')
    ax.set(xlabel='Recall',ylabel='Precision',title='Held-out precision–recall: synthetic transactions',xlim=(0,1),ylim=(0,1))
    ax.legend();fig.tight_layout();fig.savefig(out/'precision_recall.svg',metadata={'Date':None});plt.close(fig)
    r=test_results[selected]
    fig,ax=plt.subplots(figsize=(5,4));matrix=np.array([[r['tn'],r['fp']],[r['fn'],r['tp']]])
    ax.imshow(matrix,cmap='Blues')
    for i in range(2):
        for j in range(2):ax.text(j,i,str(matrix[i,j]),ha='center',va='center',color='white' if matrix[i,j]>matrix.max()/2 else 'black')
    ax.set(xticks=[0,1],yticks=[0,1],xticklabels=['No alert','Alert'],yticklabels=['Non-fraud','Fraud'],xlabel='Prediction',ylabel='Actual synthetic label',title='Selected model: held-out confusion matrix')
    fig.tight_layout();fig.savefig(out/'confusion_matrix.svg',metadata={'Date':None});plt.close(fig)
    lines=['# Fraud evaluation — synthetic data only','',
      f"30,000 simulated transactions. Selected **{selected}**, threshold **{threshold:.3f}**, using validation cost only.",'',
      'False-positive cost = 1; false-negative cost = 25 arbitrary units. These are assumptions, not dollar losses.', '',
      '| Split | Transactions | Fraud cases | Fraud rate |','|---|---:|---:|---:|']
    for k,v in data['split'].items():lines.append(f"| {k} | {v['rows']} | {v['fraud_cases']} | {v['fraud_rate']:.2%} |")
    lines+=['','## Held-out comparison','', '| Model | Threshold | Precision | Recall | AP | FP | FN | Assumed cost |','|---|---:|---:|---:|---:|---:|---:|---:|']
    for name,r in test_results.items():lines.append(f"| {name} | {r['threshold']:.3f} | {r['precision']:.2%} | {r['recall']:.2%} | {r['average_precision']:.4f} | {r['fp']} | {r['fn']} | {r['illustrative_cost']} |")
    lines+=['','## Interpretation','',
      'A no-alert classifier can look accurate on rare events while missing every fraud. Precision, recall, average precision (AP), false positives and false negatives expose the trade-off.',
      'AP is the scikit-learn weighted precision–recall summary, not trapezoidal PR area. Baseline AP for constant scores equals held-out prevalence.',
      'The selected model is fixed from validation; test rankings are reported without changing the choice.',
      'Predicted scores are uncalibrated model outputs, not validated real-world fraud probabilities.',
      'This simulator contains no real financial records or delayed labels. Time splitting demonstrates procedure; it does not prove robustness to real drift.',
      'There are no repeated customer identities. Real deployment requires group/leakage review, timestamp-safe feature computation, label-delay handling, calibration, monitoring and independent evaluation.',
      'No claim of prevented fraud, money saved, business impact or production readiness is supported.']
    (out/'RESULTS.md').write_text('\n'.join(lines)+'\n')
    print(json.dumps({'selected_model':selected,'threshold':threshold,'selected_test_metrics':test_results[selected]},indent=2))
    print('PASS: chronological split checks; fitted models and reports saved')
if __name__=='__main__':main()
